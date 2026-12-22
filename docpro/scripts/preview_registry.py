"""Project navigation for an explicitly selected registry, with cooperative writes."""
from __future__ import annotations

from contextlib import contextmanager
from copy import deepcopy
from native_platform import exclusive_lock, is_link
from document_labels import apply_labels
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.parse import quote, unquote


CATEGORIES = {'software': '软件工程', 'operations': '运维', 'research': '科研', 'general': '其他 · 通用'}


def document_ignore(value):
    """Exact, root-relative entries; a directory entry includes its descendants."""
    if not isinstance(value, list):
        raise ValueError('ignore 必须是相对路径列表')
    result = []
    for entry in value:
        if not isinstance(entry, str) or not entry or entry.startswith('/') or '\\' in entry:
            raise ValueError('ignore 必须使用文档根目录内的相对路径')
        entry = entry.removeprefix('./').rstrip('/')
        if any(part in {'', '.', '..'} for part in entry.split('/')) or re.search(r'[\x00-\x1f]|^[A-Za-z]:', entry):
            raise ValueError('ignore 路径无效，不支持上级路径或绝对路径')
        if entry not in result:
            result.append(entry)
    return result


def _route(focus):
    if not isinstance(focus, str) or not focus.startswith('#/') or len(focus) > 8192:
        raise ValueError('focus 必须是项目内的 #/文档[/章节] 路由')
    parts = focus[2:].split('/')
    if len(parts) > 2 or not parts[0] or re.search(r'%(?![a-fA-F0-9]{2})', focus):
        raise ValueError('focus 路由格式无效')
    try:
        parts = [unquote(part, errors='strict') for part in parts]
    except UnicodeError as error:
        raise ValueError('focus 编码无效') from error
    if any(any(ord(char) < 32 for char in part) for part in parts):
        raise ValueError('focus 不能包含控制字符')
    return parts[0], parts[1] if len(parts) == 2 else ''


def _url(doc, anchor=''):
    return '#/' + quote(doc, safe='') + ('/' + quote(anchor, safe='') if anchor else '')


def _focus(value, project):
    if value == '':
        return _url(project['home'])
    doc, anchor = _route(value)
    return _url(doc, anchor) if doc in project['pages'] else _url(project['home'])


def _leaves(nodes):
    for node in nodes:
        if node['child']:
            yield from _leaves(node['child'])
        else:
            yield node


def _projects(projects):
    result, ids = {}, set()
    for project in projects:
        source = str(Path(project['source']).resolve())
        identifier = project['id']
        if not re.fullmatch(r'[A-Za-z0-9_-]+', identifier) or identifier in ids or source in result:
            raise ValueError('文档项目标识或源码路径重复/无效')
        if project['type'] not in CATEGORIES or project['home'] not in project['pages']:
            raise ValueError('文档项目分类或首页无效')
        ids.add(identifier)
        result[source] = {**project, 'source': source}
    return result


def _validate(value):
    if not isinstance(value, dict) or value.get('schemaVersion') != 1 or not isinstance(value.get('nodes'), list):
        raise ValueError('文档注册表格式无效；原文件已保留')
    last = value.get('lastProject')
    if last is not None and (not isinstance(last, str) or not Path(last).is_absolute()):
        raise ValueError('lastProject 必须是项目绝对路径或 null')
    paths = set()

    def visit(nodes):
        orders = set()
        for node in nodes:
            if not isinstance(node, dict):
                raise ValueError('导航节点必须是对象')
            order = node.get('id')
            if not isinstance(order, str) or not re.fullmatch(r'(?:0[1-9]|[1-9][0-9])', order) or order in orders:
                raise ValueError('同级 id 必须是互不重复的 01～99')
            orders.add(order)
            if not isinstance(node.get('name'), str) or not node['name'].strip() or not isinstance(node.get('desc'), str):
                raise ValueError('导航节点需要 name 和 desc')
            if not isinstance(node.get('child'), list):
                raise ValueError('child 必须是数组')
            if node['child']:
                if 'path' in node or 'focus' in node:
                    raise ValueError('分组不能同时注册项目')
                visit(node['child'])
            else:
                if 'ignore' in node:
                    document_ignore(node['ignore'])
                path = node.get('path')
                if not isinstance(path, str) or not Path(path).is_absolute() or path != str(Path(path).resolve()) or path in paths:
                    raise ValueError('叶子 path 必须是唯一、规范化的绝对路径')
                paths.add(path)
                # 暂缺项目清空位置后保留空值；恢复时用真实配置中的首页，不猜路径。
                if node.get('focus') != '':
                    _route(node.get('focus'))

    visit(value['nodes'])
    return value


def _next_id(nodes):
    used = {node['id'] for node in nodes}
    for number in range(1, 100):
        candidate = f'{number:02}'
        if candidate not in used:
            return candidate
    raise ValueError('同级导航节点最多 99 个')


class Registry:
    def __init__(self, path: Path):
        self.path = Path(path)

    def _bytes(self):
        if is_link(self.path):
            raise ValueError('注册表不能是符号链接')
        try:
            return self.path.read_bytes()
        except FileNotFoundError:
            return None

    def _load(self, raw):
        if raw is None:
            raise ValueError('文档注册表尚未生成，请先准备对应运行环境')
        try:
            return _validate(json.loads(raw))
        except (UnicodeError, json.JSONDecodeError) as error:
            raise ValueError('文档注册表损坏；原文件已保留') from error

    @contextmanager
    def _locked(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        lock_path = self.path.with_suffix('.lock')
        with exclusive_lock(lock_path):
            yield

    def _write(self, value, before):
        _validate(value)
        raw = (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
        if raw == before:
            return
        descriptor, filename = tempfile.mkstemp(prefix='.register-', suffix='.json', dir=self.path.parent)
        temporary = Path(filename)
        try:
            with os.fdopen(descriptor, 'wb') as output:
                output.write(raw)
                output.flush()
                os.fsync(output.fileno())
            # 编辑器不一定遵守协作锁：提交前发现外部改动就停止，保留外部内容。
            if self._bytes() != before:
                raise ValueError('注册表在写入前被外部修改，请重试；未覆盖外部内容')
            os.replace(temporary, self.path)
        finally:
            temporary.unlink(missing_ok=True)

    def sync(self, projects: list[dict]):
        available = _projects(projects)
        with self._locked():
            before = self._bytes()
            value = self._load(before) if before is not None else {'schemaVersion': 1, 'nodes': [], 'lastProject': None}
            nodes = value['nodes']
            for kind, label in CATEGORIES.items():
                members = sorted((p for p in available.values() if p['type'] == kind), key=lambda p: (not p['template'], p['id']))
                if not members:
                    continue
                member_paths = {p['source'] for p in members}
                # 定位已有分类靠项目身份，不依赖用户可编辑的名称或排序号。
                group = next((n for n in nodes if any(leaf['path'] in member_paths for leaf in _leaves([n]))), None)
                existing = {leaf['path'] for leaf in _leaves(nodes)}
                additions = [p for p in members if p['source'] not in existing]
                if not additions:
                    continue
                if group is None:
                    group = {'id': _next_id(nodes), 'name': label, 'desc': label + '文档项目', 'child': []}
                    nodes.append(group)
                elif not group['child']:
                    leaf = deepcopy(group)
                    leaf['id'] = '01'
                    # 默认分类名下移时明确它是模板；用户改过的名字保留。
                    if leaf['name'] == label:
                        leaf['name'] = label + '模板'
                    group = {key: val for key, val in group.items() if key not in {'path', 'focus', 'documentLabels'}}
                    group['child'] = [leaf]
                    nodes[next(i for i, n in enumerate(nodes) if n['id'] == group['id'])] = group
                for project in additions:
                    leaf = {'id': _next_id(group['child']), 'name': label + '模板' if project['template'] else project['title'],
                            'desc': ('文档工程模板' if project['template'] else '本地参考案例') + '：' + project['title'],
                            'child': [], 'path': project['source'], 'focus': _url(project['home'])}
                    if not group['child'] and len(members) == 1:
                        group.update({**leaf, 'id': group['id'], 'name': label})
                    else:
                        group['child'].append(leaf)
            for leaf in _leaves(nodes):
                if leaf['path'] in available:
                    leaf['focus'] = _focus(leaf['focus'], available[leaf['path']])
            self._write(value, before)
            return value

    def document_options(self, source):
        if self._bytes() is None:
            return []
        value = self._load(self._bytes())
        leaf = next((n for n in _leaves(value['nodes']) if n['path'] == source), {})
        return document_ignore(leaf.get('ignore', []))

    def sync_projects(self, projects: list[dict], rename_source=None, ignore_source=None):
        """Register real projects without imposing the preview's template categories."""
        available = _projects(projects)
        with self._locked():
            before = self._bytes()
            value = self._load(before) if before is not None else {'schemaVersion': 1, 'nodes': [], 'lastProject': None}
            registered = {node['path'] for node in _leaves(value['nodes'])}
            for source, project in available.items():
                if source not in registered:
                    value['nodes'].append({'id': _next_id(value['nodes']), 'name': project['title'],
                                           'desc': '文档项目：' + project['title'], 'child': [],
                                           'path': source, 'focus': _url(project['home']),
                                           **({'ignore': project.get('ignore', [])} if project.get('mode') == 'documents' else {})})
            for node in _leaves(value['nodes']):
                if node['path'] in available:
                    # The saved manifest can predate a newly added page. Resolve live
                    # focus against fresh metadata when opening, never erase it on setup.
                    if not available[node['path']].get('live'):
                        node['focus'] = _focus(node['focus'], available[node['path']])
                    if node['path'] == rename_source:
                        node['name'] = available[node['path']]['title']
                    if node['path'] == ignore_source:
                        node['ignore'] = document_ignore(available[node['path']]['ignore'])
            self._write(value, before)
            return value

    def view(self, projects: list[dict]) -> dict:
        available = _projects(projects)
        value = self._load(self._bytes())

        def decorate(nodes):
            for node in nodes:
                node.pop('documentLabels', None)
                if node['child']:
                    decorate(node['child'])
                else:
                    project = available.get(node['path'])
                    # 稳定入口在点击时由服务读取最新 focus，避免另一个标签的旧快照覆盖跳转位置。
                    node.update({'available': project is not None, 'projectId': project['id'] if project else None,
                                 'readingId': project.get('readingId', 'docpro-preview-' + project['id']) if project else None,
                                 'url': '/open/' + project['id'] if project else None})
                    if project and not (project.get('live') and node['focus']):
                        node['focus'] = _focus(node['focus'], project)
            nodes.sort(key=lambda node: node['id'])

        decorate(value['nodes'])
        return value

    def labels(self, project, payload, request):
        with self._locked():
            before = self._bytes()
            value = self._load(before)
            leaf = next((n for n in _leaves(value['nodes']) if n['path'] == project['source']), None)
            if leaf is None:
                raise ValueError('项目未在当前注册表中登记')
            result = apply_labels(leaf, project, payload, request)
            unchanged = 'reset' in request and result['mark']['rev'] == request['expect']
            if request and 'inspect' not in request and not unchanged:
                self._write(value, before)
            return result

    def update_focus(self, project_id: str, focus: str, projects: list[dict]) -> dict:
        available = _projects(projects)
        project = next((p for p in available.values() if p['id'] == project_id), None)
        if project is None:
            raise ValueError('未登记或不可用的文档项目')
        normalized = _focus(focus, project)
        with self._locked():
            before = self._bytes()
            value = self._load(before)
            leaf = next((n for n in _leaves(value['nodes']) if n['path'] == project['source']), None)
            if leaf is None:
                raise ValueError('项目未在当前注册表中登记')
            leaf['focus'] = normalized
            value['lastProject'] = project['source']
            self._write(value, before)
        return {'focus': normalized, 'lastProject': project['source']}

    def reset_focus(self, project_id: str, projects: list[dict]) -> dict:
        known = _projects(projects)
        current = next((p for p in known.values() if p['id'] == project_id), None)
        if current is None:
            raise ValueError('未登记或不可用的文档项目')
        with self._locked():
            before = self._bytes()
            value = self._load(before)
            registered = list(_leaves(value['nodes']))
            if not any(node['path'] == current['source'] for node in registered):
                raise ValueError('项目未在当前注册表中登记')
            for node in registered:
                project = known.get(node['path'])
                node['focus'] = _url(project['home']) if project else ''
            value['lastProject'] = current['source']
            self._write(value, before)
        return {'ok': True, 'url': '/p/' + project_id + '/' + _url(current['home'])}

    def landing(self, projects: list[dict]) -> str:
        value = self.view(projects)
        leaves = list(_leaves(value['nodes']))
        chosen = next((n for n in leaves if n['path'] == value.get('lastProject') and n['available']), None)
        chosen = chosen or next((n for n in leaves if n['projectId'] == 'template-software'), None)
        chosen = chosen or next((n for n in leaves if n['available']), None)
        if chosen is None:
            raise ValueError('没有可用的文档项目')
        return '/p/' + chosen['projectId'] + '/' + chosen['focus']
