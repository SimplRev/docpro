"""Read-through local documents. Only metadata and search results live in memory."""
from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import threading
from preview_registry import document_ignore
from native_platform import HIDDEN, WINDOWS, is_link, safe_child


def reader_query(helper, request):
    result = subprocess.run([helper['node'], helper['script']], input=json.dumps(request),
                            capture_output=True, encoding='utf-8', timeout=120, **HIDDEN)
    if result.returncode:
        raise ValueError(result.stderr.strip() or '文档目录读取失败')
    return json.loads(result.stdout)


def file_signature(stat):
    # Strings preserve nanoseconds across the Python/JavaScript boundary. Inode
    # and ctime also catch atomic editor saves that retain size and mtime.
    return ':'.join(str(value) for value in (stat.st_dev, stat.st_ino, stat.st_size,
                                            stat.st_mtime_ns, stat.st_ctime_ns, stat.st_mode))


def input_state(project):
    """Check directory membership and file stats, without parsing Markdown."""
    root = Path(project['source'])
    state = {}
    if project.get('mode') == 'documents':
        ignored = document_ignore(project.get('ignore') or [])

        def visit(folder, prefix=''):
            with os.scandir(folder) as entries:
                for entry in entries:
                    identifier = prefix + entry.name
                    if (entry.name.startswith('.') or entry.name in {'node_modules', 'dist', '__pycache__'}
                            or any(identifier == item or identifier.startswith(item + '/') for item in ignored)
                            or entry.is_symlink() or (WINDOWS and is_link(Path(entry.path)))):
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        state[identifier + '/'] = 'directory'
                        visit(entry.path, identifier + '/')
                    elif entry.is_file(follow_symlinks=False):
                        state[identifier] = file_signature(entry.stat(follow_symlinks=False))
        visit(root)
    else:
        config_path = safe_child(root, 'docpro.config.json')
        state['docpro.config.json'] = file_signature(config_path.stat())
        config = json.loads(config_path.read_text(encoding='utf-8'))
        identifiers = [config['home'], *(key for key in config['documents'] if key.endswith('.md')),
                       *config['publish']['sources'], *config['publish']['assets']]
        for identifier in identifiers:
            relative = 'public/' + identifier if identifier.startswith('brand/') else identifier
            state[identifier] = file_signature(safe_child(root, relative).lstat())
    return state


class _ProjectCache:
    def __init__(self):
        self.lock = threading.RLock()
        self.catalog = None
        self.search = None


def _options(project):
    return {**{key: project.get(key) for key in ('id', 'source', 'mode', 'title')},
            'ignore': tuple(project.get('ignore') or ())}


class LiveDocuments:
    def __init__(self, cache, helper):
        self.cache = Path(cache)
        self.helper = helper
        self._projects = {}
        self._lock = threading.Lock()

    def _project(self, project):
        with self._lock:
            key = project['id']
            if key not in self._projects:
                self._projects[key] = _ProjectCache()
            return self._projects[key]

    def catalog(self, project, refresh=False):
        cache = self._project(project)
        with cache.lock:
            previous = cache.catalog
            options = _options(project)
            same_options = previous is not None and previous['options'] == options
            if same_options and not refresh:
                return previous
            # Capture before reading: a concurrent save will be detected on
            # the next refresh, rather than stamping old data with new stats.
            state = input_state(project)
            if same_options and previous['state'] == state:
                return previous
            request = {'project': project, 'state': state}
            if same_options and project.get('mode') != 'documents':
                request['previous'] = {'state': previous['state'], 'payload': previous['payload']}
            model = reader_query(self.helper, request)
            script = ('window.DOCPRO_CONTENT=' + json.dumps(model['payload'], ensure_ascii=False).replace('<', '\\u003c') + ';\n').encode('utf-8')
            pages = [page['id'] for page in model['payload']['pages']]
            complete = {**model, 'options': options, 'state': state, 'script': script,
                        'pages': pages, 'page_ids': frozenset(pages)}
            if not same_options:
                cache.search = None
            # Only publish a complete snapshot. Registry reads never wait for a parser.
            with self._lock:
                cache.catalog = complete
            return complete

    @staticmethod
    def _descriptor(project, model):
        return {**project, 'home': model['payload']['config']['home'], 'pages': model['pages']}

    def cached_descriptor(self, project):
        with self._lock:
            cache = self._projects.get(project['id'])
            model = cache.catalog if cache else None
        if model is None or model['options'] != _options(project):
            return project
        return self._descriptor(project, model)

    def descriptor(self, project, refresh=False):
        return self._descriptor(project, self.catalog(project, refresh))

    def document(self, project, identifier):
        model = self.catalog(project)
        if identifier not in model['page_ids']:
            raise FileNotFoundError('文档不存在，请刷新页面')
        if identifier in model['generated']:
            return model['generated'][identifier]
        return self._original(project, model, identifier).read_bytes().decode('utf-8')

    def original(self, project, identifier, asset=False):
        return self._original(project, self.catalog(project), identifier, asset)

    @staticmethod
    def _original(project, model, identifier, asset=False):
        if asset and identifier not in model['payload']['assets']:
            raise FileNotFoundError('附件不存在，请刷新页面')
        filename = model['files'].get(identifier)
        if filename is None:
            raise FileNotFoundError('原文件不存在，请刷新页面')
        filename = Path(filename)
        root = Path(project['source']).resolve()
        if filename.resolve() != filename or not filename.is_relative_to(root) or not filename.is_file():
            raise FileNotFoundError('原文件已移动或删除，请刷新页面')
        return filename

    def search(self, project):
        cache = self._project(project)
        with cache.lock:
            model = self.catalog(project)
            previous = cache.search
            if previous is not None and previous['state'] == model['state']:
                return previous['entries']
            entries = reader_query(self.helper, {'action': 'search', 'pages': model['payload']['pages'],
                                  'files': model['files'], 'generated': model['generated'],
                                  'assets': model['payload']['assets'], 'state': model['state'],
                                  'previous': previous,
                                  'cacheDir': str(self.cache / 'search-cache' / project['id'])})
            cache.search = {'state': model['state'], 'generated': model['generated'], 'entries': entries}
            return entries
