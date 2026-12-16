#!/usr/bin/env python3
"""Prepare the user's shared docpro reader; sources stay in their own projects."""
from __future__ import annotations

import argparse
from native_platform import cli_encoding, exclusive_lock, is_link, open_browser
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
from docpro import SKILL, read_json
from preview import build_lock, build_reader, dependencies
from preview_registry import Registry, document_ignore
from preview_server import SERVICE_FILES, atomic_json, manifest, safe_child, service_status, start_service, stop_service
from runtime_autostart import (DEFAULT_PORT, start_autostart, stop_autostart,
                               start_windows, stop_windows)
from live_documents import LiveDocuments

MARKER = 'cfushn_docpro generated runtime v1'
TYPES = ['software', 'operations', 'research', 'general']


def runtime_root():
    return Path.home() / '.docpro/.docpro/runtime'


def check_layout(root):
    hub = Path.home() / '.docpro'
    if root == hub or root == hub / '.docpro':
        raise ValueError('文档根和知识目录不能用作运行目录')
    if root != hub / '.docpro/runtime':
        if root.is_relative_to(hub) or hub.is_relative_to(root):
            raise ValueError('隔离运行目录必须位于全局文档之外')
        return
    if root.resolve() != root:
        raise ValueError('运行目录不能经过符号链接')
    if hub.exists():
        names = {p.name for p in hub.iterdir()}
        if names.intersection({'.managed', 'projects.json', 'register.json', 'runtime.json', '.setup.lock'}):
            raise ValueError('发现旧运行数据，请先停服并离线迁移；不合并或覆盖')
        if (hub / 'docpro.config.json').is_file():
            config = read_json(safe_child(hub, 'docpro.config.json'))
            if not config['project']['id']:
                raise ValueError('全局文档工程缺少标识')
        elif names - {'.docpro', '.DS_Store'}:
            raise ValueError('未知全局目录，未写入')
        elif (hub / '.docpro').exists() and any(p.name != 'runtime' for p in (hub / '.docpro').iterdir()):
            raise ValueError('未知知识目录，未写入')
    if root.exists() and any(root.iterdir()) and not (root / '.managed').exists() and not (root / '.setup.lock').exists():
        raise ValueError('未知运行目录，未写入')
    for folder in (hub, hub / '.docpro'):
        folder.mkdir(mode=0o700, exist_ok=True)


def prepare_root(root):
    root = Path(root).expanduser().absolute()
    if root.resolve() != root:
        raise ValueError('统一运行目录不得包含符号链接')
    if root.exists() and not root.is_dir():
        raise ValueError('统一运行路径不是目录')
    check_layout(root)
    marker = root / '.managed'
    if (root / 'docpro.config.json').exists() or (root / '.git').exists():
        raise ValueError('不能将工程目录用作运行目录')
    if marker.is_symlink():
        raise ValueError('运行标记不能是符号链接')
    existing = {p.name for p in root.iterdir()} if root.exists() else set()
    if existing and '.setup.lock' not in existing:
        if is_link(marker) or not marker.is_file() or marker.read_text(encoding='ascii') != MARKER:
            raise ValueError('保留已有非受管 ~/.docpro 内容；请先检查，未覆盖')
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    with exclusive_lock(root / '.setup.lock'):
        if marker.exists():
            if is_link(marker) or marker.read_text(encoding='ascii') != MARKER:
                raise ValueError('运行目录标记无效；已停止写入')
        else:
            if any(p.name != '.setup.lock' for p in root.iterdir()):
                raise ValueError('运行目录存在未登记内容；已停止写入')
            marker.write_text(MARKER, encoding='ascii')
        for name in ['service', 'shared', 'projects', 'deps', 'work', 'logs']:
            folder = safe_child(root, name)
            folder.mkdir(exist_ok=True)
    return root


def project_info(target, kind, previous):
    target = Path(target).expanduser().resolve(strict=True)
    if not target.is_dir():
        raise ValueError('项目路径不是目录')
    # Skill demonstrations are a separate universe; register only an explicit copy.
    for excluded in [SKILL / 'assets/templates', SKILL / 'references/examples', SKILL / '.preview']:
        if target.is_relative_to(excluded.resolve()):
            raise ValueError('技能模板和案例使用 preview.py；真实注册请先装配到自己的项目目录')
    config = read_json(safe_child(target, 'docpro.config.json'))
    identifier = config['project']['id']
    if not isinstance(identifier, str) or not identifier or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-' for c in identifier):
        raise ValueError('project.id 只能包含字母、数字、下划线和连字符')
    source = str(target)
    for old in previous:
        if old['id'] == identifier and old['source'] != source:
            raise ValueError('project.id 已用于其他路径；复制工程需先设置新的 project.id，不自动覆盖原项目')
        if old['source'] == source and old['id'] != identifier:
            raise ValueError('已登记工程的 project.id 发生变化；请先核对，不自动替换身份')
    old = next((p for p in previous if p['source'] == source), None)
    return config, {'id': identifier, 'readingId': identifier, 'type': kind or (old or {}).get('type', 'general'),
                    'title': config['project']['title'], 'source': source, 'template': False}


def install_service(root):
    for name in SERVICE_FILES:
        source = SKILL / 'scripts' / name
        target = safe_child(root, 'service/' + name)
        if not target.exists() or target.read_bytes() != source.read_bytes():
            fd, temporary = tempfile.mkstemp(dir=target.parent, prefix='.service-')
            try:
                with os.fdopen(fd, 'wb') as output:
                    output.write(source.read_bytes())
                os.replace(temporary, target)
            finally:
                Path(temporary).unlink(missing_ok=True)


def plain_project(target, previous, alias=None):
    old = next((p for p in previous if p['source'] == str(target)), None)
    if old and old.get('mode') != 'documents':
        raise ValueError('该路径已按工程模式登记，请使用原工程入口；不自动转换模式')
    if not target.is_dir():
        raise ValueError('纯文档路径不是目录')
    if alias is not None and not alias.strip():
        raise ValueError('别名不能为空')
    identifier = (old or {}).get('id') or 'documents-' + hashlib.sha256(str(target).encode()).hexdigest()[:20]
    return {'id': identifier, 'readingId': identifier, 'type': 'general', 'mode': 'documents',
            'title': alias if alias is not None else (old or {}).get('title', target.name),
            'source': str(target), 'template': False}


def ensure_runtime(root=None, target=None, kind=None, start=True, documents=False, alias=None, ignore=None):
    official = root is None
    destination = (Path(root) if root else runtime_root()).expanduser().absolute()
    if target is not None:
        source = Path(target).expanduser().resolve(strict=True)
        global_project = source == Path.home() / '.docpro' and destination == runtime_root() and not documents
        if (source.is_relative_to(Path.home() / '.docpro/.docpro') or source.is_relative_to(destination)
                or (destination.is_relative_to(source) and not global_project)):
            raise ValueError('运行目录与文档工程必须相互独立')
    root = prepare_root(destination)
    with build_lock(root):
        if (root / 'projects.json').exists() != (root / 'register.json').exists():
            raise ValueError('登记和项目清单不完整，保留现场')
        old = manifest(root) if (root / 'projects.json').exists() else {'projects': []}
        projects = old['projects']
        hub = Path.home() / '.docpro'
        if root == hub / '.docpro/runtime' and (hub / 'docpro.config.json').is_file():
            project_info(hub, None, projects)
        if any(Path(p['source']).resolve().is_relative_to(hub / '.docpro') for p in projects):
            raise ValueError('登记包含全局暗线或运行目录，保留现场')
        registry = Registry(root / 'register.json')
        if target is not None:
            target = Path(target).expanduser().resolve(strict=True)
            previous = next((p for p in projects if p['source'] == str(target)), None)
            documents = documents or (previous or {}).get('mode') == 'documents'
            if documents:
                item = plain_project(target, projects, alias)
                item['ignore'] = document_ignore(ignore) if ignore is not None else registry.document_options(str(target))
            else:
                if alias is not None or ignore is not None:
                    raise ValueError('--alias/--ignore 仅用于纯文档目录')
                config, item = project_info(target, kind, projects)
        # Validate the existing registry before installing dependencies or rebuilding.
        if (root / 'register.json').exists():
            registry.view(projects)
        modules = dependencies(root)
        _, reader_work, shared = build_reader(root, modules)
        helper = {'node': shutil.which('node'), 'script': str(reader_work / 'scripts/live-content.mjs')}
        if helper['node'] is None:
            raise ValueError('未找到 Node.js，无法读取文档目录')
        if target is not None:
            item['live'] = True
            item = LiveDocuments(root, helper).descriptor(item, refresh=True)
            projects = [p for p in projects if p['id'] != item['id']] + [item]
        # Existing registrations switch to original-file reads without repacking or touching sources.
        projects = [{**{k: v for k, v in p.items() if k not in {'dataDir', 'fingerprint'}}, 'live': True} for p in projects]
        # Publish only validated descriptors; a failed read preserves existing registrations.
        registry.sync_projects(projects, rename_source=str(target) if target is not None and alias is not None else None,
                               ignore_source=str(target) if target is not None and ignore is not None else None)
        atomic_json(root / 'projects.json', {'schemaVersion': 1, 'sharedDir': shared.relative_to(root).as_posix(),
                                            'liveReader': helper, 'projects': projects})
        install_service(root)
        result = {'root': str(root), 'registry': str(root / 'register.json'), 'projects': len(projects)}
        if start:
            if official and sys.platform == 'darwin':
                runtime = start_autostart(root)
                result['autostart'] = 'enabled: macOS 当前用户登录后启动并保持运行'
            elif official and sys.platform == 'win32':
                runtime = start_windows(root)
                result['autostart'] = runtime.get('autostart', 'enabled: Windows 当前用户登录后后台启动')
            else:
                runtime = start_service(root, port=DEFAULT_PORT if official else 0)
                result['autostart'] = 'not-configured: 隔离目录或本平台未配置自动启动'
            result['url'] = runtime['url'] + ('open/' + item['id'] if target is not None else '')
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['setup', 'start', 'register', 'stop', 'status', 'disable-autostart'])
    parser.add_argument('target', nargs='?', type=Path, help='本次登记或更新的工程；不扫描其他目录')
    parser.add_argument('--type', choices=TYPES, help='工程类型；省略时保留原类型，新工程为 general')
    parser.add_argument('--alias', help='纯文档目录显示别名；省略时保留已登记名称或使用目录名')
    parser.add_argument('--ignore', nargs='*', help='纯文档排除的相对路径；省略保留注册值，只写 --ignore 则清空')
    parser.add_argument('--open', action='store_true', help='启动成功后打开浏览器')
    parser.add_argument('--root', type=Path, help='隔离测试目录；日常使用保持默认 ~/.docpro/.docpro/runtime')
    args = parser.parse_args()
    root = (args.root or runtime_root()).expanduser().absolute()
    try:
        if args.root and root.resolve().is_relative_to(Path.home() / '.docpro'):
            raise ValueError('隔离目录必须在全局文档之外，正式运行请省略 --root')
        if args.action in {'stop', 'status', 'disable-autostart'}:
            if args.target or args.open or args.type or args.alias is not None or args.ignore is not None:
                raise ValueError('stop/status/disable-autostart 不接受项目、类型或打开选项')
            if args.action in {'stop', 'disable-autostart'}:
                if args.root is None and sys.platform == 'darwin':
                    stop_autostart(root, remove=args.action == 'disable-autostart')
                elif args.root is None and sys.platform == 'win32':
                    stop_windows(root, remove=args.action == 'disable-autostart')
                else:
                    stop_service(root)
                    if args.action == 'disable-autostart':
                        print('隔离目录或本平台未配置自动启动。')
            else:
                status = service_status(root)
                print(status['url'] if status else 'docpro 本机服务未运行。')
        else:
            if args.action == 'register' and (args.target is None or args.type):
                raise ValueError('register 必须指定纯文档目录，不接受工程类型')
            if (args.alias is not None or args.ignore is not None) and args.target is None:
                raise ValueError('--alias/--ignore 需要指定目录')
            result = ensure_runtime(args.root, args.target, args.type, start=args.action in {'start', 'register'},
                                    documents=args.action == 'register', alias=args.alias, ignore=args.ignore)
            print(json.dumps(result, ensure_ascii=False, indent=2))
            if args.open and 'url' in result:
                open_browser(result['url'])
        return 0
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == '__main__':
    cli_encoding()
    raise SystemExit(main())
