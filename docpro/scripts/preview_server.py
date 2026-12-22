"""Loopback-only bridge for generated readers; source files are never web roots."""
from __future__ import annotations

import argparse
import errno
from contextlib import ExitStack
from native_platform import BACKGROUND, WINDOWS, exclusive_lock, is_link, open_folder, open_typora, safe_child
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import unquote, urlsplit
from urllib.request import Request, build_opener, ProxyHandler

sys.dont_write_bytecode = True
from preview_registry import Registry
from live_documents import LiveDocuments

IDENTITY = 'cfushn_docpro-preview-v1'
RUNTIME_IDENTITY = 'cfushn_docpro-runtime-v1'
PREVIEW_MARKER = 'cfushn_docpro generated preview v1'
RUNTIME_MARKER = 'cfushn_docpro generated runtime v1'
SLUG = re.compile(r'^[A-Za-z0-9_-]+$')


SERVICE_FILES = ('preview_server.py', 'preview_registry.py', 'live_documents.py', 'native_platform.py', 'document_labels.py')


def backend_version(script=None):
    script = Path(script) if script else Path(__file__).resolve()
    digest = hashlib.sha256()
    for name in SERVICE_FILES:
        digest.update(name.encode())
        digest.update(hashlib.sha256(script.with_name(name).read_bytes()).digest())
    return digest.hexdigest()


# Keep the version of the loaded process: changing its files must not make an old
# process claim to be executing the new code before a graceful restart.
BACKEND_VERSION = backend_version()


def atomic_json(filename, value):
    filename = Path(filename)
    if is_link(filename):
        raise ValueError('状态文件不能是符号链接')
    fd, temporary = tempfile.mkstemp(prefix='.' + filename.name, dir=filename.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as output:
            json.dump(value, output, ensure_ascii=False, indent=2)
            output.write('\n')
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, filename)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def managed_profile(cache):
    marker = safe_child(cache, '.managed').read_text(encoding='utf-8')
    if marker == PREVIEW_MARKER:
        return IDENTITY, safe_child(cache, '.docpro/register.json')
    if marker == RUNTIME_MARKER:
        return RUNTIME_IDENTITY, safe_child(cache, 'register.json')
    raise ValueError('不是受管的 docpro 运行目录')


def manifest(cache):
    data = json.loads(safe_child(cache, 'projects.json').read_text(encoding='utf-8'))
    if data.get('schemaVersion') != 1 or not isinstance(data.get('projects'), list):
        raise ValueError('文档构建清单无效，请重新构建')
    if not data['sharedDir'].startswith('shared/'):
        raise ValueError('共享阅读器目录无效')
    safe_child(cache, data['sharedDir'])
    ids = set()
    for item in data['projects']:
        if not SLUG.fullmatch(item['id']) or item['id'] in ids:
            raise ValueError('文档项目标识无效或重复')
        ids.add(item['id'])
        if item.get('live'):
            continue
        if not item['dataDir'].startswith('projects/'):
            raise ValueError('项目内容目录无效')
        safe_child(cache, item['dataDir'])
    return data


def available_projects(cache, data):
    return [p for p in data['projects'] if Path(p['source']).is_dir()
            and (p.get('live') or safe_child(cache, p['dataDir'] + '/content.js').is_file())]


def typora_targets(cache, project, document):
    """Resolve the displayed page to its original project and Markdown, never a cache copy."""
    if not isinstance(document, str) or document not in project['pages']:
        raise ValueError('当前文档未在此项目中登记，请刷新阅读器')
    directory = Path(project['source'])
    if project.get('mode') == 'documents':
        source = safe_child(cache, project['dataDir'] + '/content.js').read_text(encoding='utf-8')
        payload = json.loads(source.removeprefix('window.DOCPRO_CONTENT=').strip().removesuffix(';'))
        page = next((p for p in payload['pages'] if p['id'] == document), None)
        if page is None:
            raise ValueError('当前文档内容包不存在，请重新注册')
        if page.get('generated'):
            return directory, None
    filename = safe_child(directory, document)
    if filename.suffix.lower() not in {'.md', '.markdown'} or not filename.is_file():
        raise ValueError('当前 Markdown 源文件不存在，请刷新文档项目')
    return directory, filename


def leaves(nodes):
    for node in nodes:
        if node['child']:
            yield from leaves(node['child'])
        else:
            yield node


class PreviewServer(ThreadingHTTPServer):
    daemon_threads = True
    # SO_REUSEADDR can claim a different listener's port on Windows.
    allow_reuse_address = not WINDOWS

    def __init__(self, cache, port=0):
        self.cache = Path(cache).resolve()
        self.identity, registry = managed_profile(self.cache)
        self.registry = Registry(registry)
        self.live = None
        self._reader_lock = threading.Lock()
        self.token = secrets.token_urlsafe(32)
        self.preferred_port = port
        try:
            super().__init__(('127.0.0.1', port), PreviewHandler)
        except OSError as error:
            if not port or error.errno != errno.EADDRINUSE:
                raise
            super().__init__(('127.0.0.1', 0), PreviewHandler)
        self.origin = f'http://127.0.0.1:{self.server_port}'

    def documents(self, data):
        # Invalidate catalogs when the shared reader changes.
        helper = {**data['liveReader'], 'readerVersion': data['sharedDir']}
        with self._reader_lock:
            if self.live is None or self.live.helper != helper:
                self.live = LiveDocuments(self.cache, helper)
            return self.live

    def current_projects(self, data):
        projects = available_projects(self.cache, data)
        projects = [{**p, 'ignore': self.registry.document_options(p['source'])}
                    if p.get('live') and p.get('mode') == 'documents' else p for p in projects]
        if self.live and 'liveReader' in data:
            live = self.documents(data)
            projects = [live.cached_descriptor(p) if p.get('live') else p for p in projects]
        return projects


class PreviewHandler(BaseHTTPRequestHandler):
    server_version = 'docpro-preview'

    def log_message(self, fmt, *args):
        # Paths may contain private titles; logs record status only.
        if len(args) > 1 and str(args[1]).isdigit() and int(args[1]) >= 400:
            print('HTTP', args[1], flush=True)

    def send(self, status, body=b'', content_type='application/json; charset=utf-8', headers=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.response_headers(status, len(body), content_type, headers)
        if self.command != 'HEAD':
            self.wfile.write(body)

    def response_headers(self, status, length, content_type, headers=None):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(length))
        self.send_header('Cache-Control', (headers or {}).get('Cache-Control', 'no-store'))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        for key, value in (headers or {}).items():
            if key != 'Cache-Control':
                self.send_header(key, value)
        self.end_headers()

    def trusted_request(self, write=False):
        host = urlsplit(self.server.origin).netloc
        origin = self.headers.get('Origin')
        if self.headers.get('Host') != host or (origin and origin != self.server.origin):
            return False
        if self.headers.get('Sec-Fetch-Site') == 'cross-site':
            return False
        if write:
            token = self.headers.get('X-Docpro-Token', '')
            return (self.headers.get('Content-Type', '').split(';')[0] == 'application/json'
                    and token.isascii() and secrets.compare_digest(token, self.server.token))
        return True

    def redirect(self, url):
        self.send(302, b'', headers={'Location': url})

    def file(self, filename, immutable=False):
        if not filename.is_file():
            self.send(404, {'error': '资源不存在，请重新构建后刷新。'})
            return
        headers = {'Accept-Ranges': 'bytes'}
        if immutable:
            headers['Cache-Control'] = 'private, max-age=31536000, immutable'
        content_type = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css'}.get(
            filename.suffix.lower()) or mimetypes.guess_type(filename)[0] or 'application/octet-stream'
        with filename.open('rb') as source:
            size = os.fstat(source.fileno()).st_size
            start, end, status = 0, size - 1, 200
            # Only GET uses Range. Unsupported/multipart ranges are ignored;
            # without a validator, If-Range safely falls back to the full file.
            range_header = self.headers.get('Range', '') if self.command == 'GET' else ''
            match = re.fullmatch(r'bytes=([0-9]*)-([0-9]*)', range_header.strip())
            if match and any(match.groups()) and not self.headers.get('If-Range'):
                first, last = match.groups()
                if first:
                    start = int(first)
                    end = min(int(last), size - 1) if last else size - 1
                else:
                    start = max(0, size - int(last))
                if size == 0 or start > end:
                    headers['Content-Range'] = f'bytes */{size}'
                    self.response_headers(416, 0, content_type, headers)
                    return
                status = 206
                headers['Content-Range'] = f'bytes {start}-{end}/{size}'
            length = end - start + 1
            self.response_headers(status, length, content_type, headers)
            if self.command == 'HEAD':
                return
            source.seek(start)
            try:
                while length:
                    chunk = source.read(min(length, 64 * 1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    length -= len(chunk)
            except ConnectionError:
                # Browsers cancel an earlier media request when seeking.
                pass

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.trusted_request():
            self.send(403, {'error': '仅允许当前本机阅读器访问。'})
            return
        try:
            path = unquote(urlsplit(self.path).path)
            if path == '/api/health':
                self.send(200, {'identity': self.server.identity, 'cache': str(self.server.cache),
                                'pid': os.getpid(), 'backendVersion': BACKEND_VERSION})
                return
            data = manifest(self.server.cache)
            projects = self.server.current_projects(data)
            if path == '/':
                registered = self.server.registry.view(projects)
                if not any(node['available'] for node in leaves(registered['nodes'])):
                    message = '尚未注册文档项目。注册项目后刷新本页。' if not registered['nodes'] else '暂无可用文档项目，请检查项目目录并重新构建。'
                    self.send(200, '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
                              '<meta name="viewport" content="width=device-width,initial-scale=1">'
                              '<title>docpro</title></head><body style="font-family:system-ui,sans-serif;'
                              'max-width:640px;margin:15vh auto;padding:24px;color:#1f2329">'
                              '<main><h1>docpro</h1><p>' + message + '</p></main></body></html>',
                              'text/html; charset=utf-8')
                else:
                    self.redirect(self.server.registry.landing(projects))
            elif path == '/api/registry':
                self.send(200, self.server.registry.view(projects))
            elif path.startswith('/open/'):
                project_id = path.removeprefix('/open/')
                projects = [self.server.documents(data).descriptor(p, refresh=True)
                            if p['id'] == project_id and p.get('live') else p for p in projects]
                leaf = next((n for n in leaves(self.server.registry.view(projects)['nodes'])
                             if n.get('projectId') == project_id and n.get('available')), None)
                if leaf is None:
                    self.send(404, {'error': '项目不可用，请检查源码目录并重新构建。'})
                else:
                    self.redirect('/p/' + project_id + '/' + leaf['focus'])
            elif path.startswith('/_reader/'):
                relative = path.removeprefix('/_reader/')
                version, _, asset = relative.partition('/')
                directory = data['sharedDir']
                if re.fullmatch(r'[a-f0-9]{64}', version):
                    directory, relative = 'shared/' + version, asset
                self.file(safe_child(self.server.cache, directory + '/' + relative), immutable=relative.startswith('assets/'))
            elif path.startswith('/p/'):
                parts = path.split('/', 3)
                project = next((p for p in projects if p['id'] == parts[2]), None)
                if project is None:
                    self.send(404, {'error': '项目不可用，请检查源码目录并重新构建。'})
                    return
                if len(parts) == 3:
                    self.redirect(path + '/')
                    return
                relative = parts[3]
                if relative in {'', 'index.html'}:
                    html = safe_child(self.server.cache, data['sharedDir'] + '/index.html').read_text(encoding='utf-8')
                    runtime = json.dumps({'projectId': project['id'], 'apiBase': '/api', 'token': self.server.token})
                    html = html.replace('<head>', '<head><script>window.DOCPRO_RUNTIME=' + runtime + ';</script>', 1)
                    self.send(200, html, 'text/html; charset=utf-8')
                elif project.get('live') and (relative == 'content.js' or relative.startswith('live/')):
                    documents = self.server.documents(data)
                    if relative == 'content.js':
                        self.send(200, documents.catalog(project, refresh=True)['script'],
                                  'text/javascript; charset=utf-8')
                    elif relative.startswith('live/document/'):
                        self.send(200, documents.document(project, relative.removeprefix('live/document/')),
                                  'text/markdown; charset=utf-8')
                    elif relative.startswith('live/asset/'):
                        self.file(documents.original(project, relative.removeprefix('live/asset/'), asset=True))
                    elif relative == 'live/search':
                        self.send(200, documents.search(project))
                    else:
                        self.send(404, {'error': '文档接口不存在。'})
                elif relative == 'content.js' or relative.split('/')[0] in {'page-chunks', 'search-chunks', 'asset-chunks', 'assets', 'brand', 'licenses'}:
                    if project.get('live'):
                        self.send(404, {'error': '此项目已直接读取原文件，请刷新页面。'})
                        return
                    filename = safe_child(self.server.cache, project['dataDir'] + '/' + relative)
                    hashed = bool(re.fullmatch(r'(page-chunks|search-chunks|asset-chunks)/[a-f0-9]{64}\.js|assets/[a-f0-9]{64}(?:\.[a-z0-9]{1,12})?', relative))
                    if hashed and not filename.is_file():
                        # A page already open before a rebuild may still reference its previous content hashes.
                        base = safe_child(self.server.cache, 'projects/' + project['id'])
                        for generation in base.iterdir():
                            if re.fullmatch(r'[a-f0-9]{64}', generation.name):
                                previous = safe_child(base, generation.name + '/' + relative)
                                if previous.is_file():
                                    filename = previous
                                    break
                    self.file(filename, immutable=hashed)
                else:
                    self.send(404, {'error': '未发布的文件。'})
            else:
                self.send(404, {'error': '入口不存在。'})
        except FileNotFoundError as error:
            self.send(404, {'error': str(error)})
        except ConnectionError:
            # A tab closed or the browser cancelled a speculative read.
            self.close_connection = True
        except (ValueError, KeyError, OSError, subprocess.SubprocessError) as error:
            self.send(409, {'error': str(error)})

    def do_POST(self):
        if not self.trusted_request(write=True):
            self.send(403, {'error': '请求来源或本机令牌无效。'})
            return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 16384:
                raise ValueError('请求长度无效')
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError('请求内容应为对象')
            path = urlsplit(self.path).path
            if path == '/api/shutdown':
                self.send(200, {'ok': True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return
            match = re.fullmatch(r'/api/projects/([A-Za-z0-9_-]+)/(focus|labels|reset-focus|open-content|open-typora)', path)
            if not match:
                self.send(404, {'error': '接口不存在。'})
                return
            project_id, action = match.groups()
            data = manifest(self.server.cache)
            projects = self.server.current_projects(data)
            project = next((p for p in projects if p['id'] == project_id), None)
            registered = any(n.get('projectId') == project_id and n.get('available')
                             for n in leaves(self.server.registry.view(projects)['nodes']))
            if project is None or not registered:
                self.send(404, {'error': '项目未登记或不可用。'})
                return
            if action == 'labels':
                payload = self.server.documents(data).catalog(project)['payload'] if project.get('live') else None
                self.send(200, self.server.registry.labels(project, payload, body))
                return
            if action == 'focus':
                self.server.registry.update_focus(project_id, body.get('focus'), projects)
            elif action == 'reset-focus':
                if body:
                    raise ValueError('清空焦点请求不接受额外参数')
                self.send(200, self.server.registry.reset_focus(project_id, data['projects']))
                return
            elif action == 'open-typora':
                if project.get('live'):
                    documents = self.server.documents(data)
                    identifier = body.get('document')
                    model = documents.catalog(project)
                    if not isinstance(identifier, str) or identifier not in model['page_ids']:
                        raise ValueError('当前文档不存在，请刷新页面')
                    directory = Path(project['source'])
                    filename = None if identifier in model['generated'] else documents.original(project, identifier)
                else:
                    directory, filename = typora_targets(self.server.cache, project, body.get('document'))
                open_typora(directory, filename)
            else:
                directory = Path(project['source']) if project.get('mode') == 'documents' else safe_child(Path(project['source']), 'content')
                if not directory.is_dir():
                    raise ValueError('项目的 content 文件夹不存在')
                open_folder(directory)
            self.send(200, {'ok': True})
        except ConnectionError:
            self.close_connection = True
        except (ValueError, KeyError, OSError, subprocess.SubprocessError) as error:
            self.send(409, {'error': str(error)})


def local_request(url, data=None, token=None):
    headers = {'Content-Type': 'application/json'} if data is not None else {}
    if token:
        headers['X-Docpro-Token'] = token
    request = Request(url, data=json.dumps(data).encode() if data is not None else None, headers=headers)
    with build_opener(ProxyHandler({})).open(request, timeout=2) as response:
        return json.load(response)


def service_status(cache):
    try:
        identity, _ = managed_profile(cache)
        runtime = json.loads(safe_child(cache, 'runtime.json').read_text(encoding='utf-8'))
        url = urlsplit(runtime['url'])
        if url.scheme != 'http' or url.hostname != '127.0.0.1' or not url.port or url.username or url.path != '/':
            return None
        health = local_request(runtime['url'] + 'api/health')
        if (runtime.get('identity') == identity and health.get('identity') == identity
                and health.get('cache') == str(Path(cache).resolve()) and health.get('pid') == runtime['pid']):
            return {**runtime, 'backendVersion': health.get('backendVersion')}
    except (ValueError, KeyError, OSError):
        pass
    return None


def start_service(cache, script=None, port=0, *, supervise=False):
    cache = Path(cache).resolve()
    identity, _ = managed_profile(cache)
    script = Path(script) if script is not None else (safe_child(cache, 'service/preview_server.py')
                                                     if identity == RUNTIME_IDENTITY else Path(__file__).resolve())
    expected_version = backend_version(script)
    existing = service_status(cache)
    if existing:
        if existing.get('backendVersion') == expected_version and existing.get('preferredPort', 0) == port:
            return existing
        stop_service(cache)
    with (cache / 'logs/server.log').open('a') as log:
        command = [sys.executable, '-B', str(script), '--cache', str(cache), '--port', str(port)]
        if supervise:
            command.append('--supervise')
        subprocess.Popen(command,
                         stdin=subprocess.DEVNULL, stdout=log, stderr=log, cwd=cache, **BACKGROUND)
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        status = service_status(cache)
        if status and status.get('backendVersion') == expected_version and status.get('preferredPort', 0) == port:
            return status
        time.sleep(.1)
    raise RuntimeError('docpro 服务启动失败，请检查运行目录的 logs/server.log。')


def stop_service(cache):
    runtime = service_status(cache)
    if not runtime:
        print('docpro 服务未运行。')
        return
    local_request(runtime['url'] + 'api/shutdown', {}, runtime['token'])
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if not (Path(cache) / 'runtime.json').exists():
            print('docpro 服务已停止。')
            return
        time.sleep(.1)
    raise RuntimeError('停止尚未完成；未强杀任何进程。')


def serve(cache, port=0):
    cache = Path(cache).resolve()
    identity, registry = managed_profile(cache)
    with ExitStack() as stack:
        try:
            stack.enter_context(exclusive_lock(safe_child(cache, 'server.lock'), wait=False))
        except BlockingIOError:
            return
        data = manifest(cache)
        Registry(registry).view(available_projects(cache, data))
        with PreviewServer(cache, port) as server:
            runtime = {'identity': identity, 'url': server.origin + '/', 'pid': os.getpid(),
                       'token': server.token, 'backendVersion': BACKEND_VERSION, 'preferredPort': port}
            atomic_json(cache / 'runtime.json', runtime)
            try:
                server.serve_forever(poll_interval=.1)
            finally:
                filename = cache / 'runtime.json'
                if filename.is_file() and json.loads(filename.read_text(encoding='utf-8')).get('pid') == os.getpid():
                    filename.unlink()


def supervise_windows(cache, port):
    # A clean HTTP shutdown exits with zero. Back off on unexpected exit and
    # bound repeated startup failures (e.g. corrupt state or a removed drive).
    cache = cache.resolve()
    if not WINDOWS or managed_profile(cache)[0] != RUNTIME_IDENTITY:
        raise ValueError('仅 Windows 正式服务支持后台恢复')
    command = [sys.executable, '-B', str(Path(__file__).resolve()), '--cache', str(cache), '--port', str(port)]
    failures = 0
    with safe_child(cache, 'logs/server.log').open('ab') as log:
        while failures < 5:
            started = time.monotonic()
            process = subprocess.run(command, cwd=cache, stdin=subprocess.DEVNULL,
                                     stdout=log, stderr=log, **BACKGROUND)
            if process.returncode == 0:
                return
            failures = 1 if time.monotonic() - started > 30 else failures + 1
            time.sleep(failures)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, required=True)
    parser.add_argument('--port', type=int, default=0, choices=range(0, 65536), metavar='PORT')
    parser.add_argument('--supervise', action='store_true')
    args = parser.parse_args()
    if args.supervise:
        supervise_windows(args.cache, args.port)
    else:
        serve(args.cache, args.port)
