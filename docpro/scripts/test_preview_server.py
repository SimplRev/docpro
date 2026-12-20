"""HTTP behavior using ephemeral loopback fixtures, never the live preview."""
import http.client
import errno
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.parse import quote

sys.dont_write_bytecode = True
from preview_registry import Registry
from preview_server import (SERVICE_FILES, BACKEND_VERSION, IDENTITY, RUNTIME_IDENTITY, PREVIEW_MARKER, RUNTIME_MARKER,
                            PreviewServer, backend_version, service_status, start_service, stop_service)


def route(doc='content/首页.md', anchor=''):
    return '#/' + quote(doc, safe='') + ('/' + quote(anchor, safe='') if anchor else '')


class PreviewServerTests(unittest.TestCase):
    def setUp(self):
        work = Path(__file__).resolve().parent.parent / '.work'
        work.mkdir(exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix='http-test-', dir=work))
        self.addCleanup(shutil.rmtree, self.root)
        self.cache = self.root / 'cache'
        shared = self.cache / 'shared/test-build'
        (shared / 'assets').mkdir(parents=True)
        (self.cache / '.managed').write_text(PREVIEW_MARKER, encoding='utf-8')
        (shared / 'index.html').write_text('<!doctype html><html><head></head><body>shared reader</body></html>')
        (shared / 'assets/reader.js').write_text('/* common reader */')
        self.projects = []
        for kind in ['software', 'operations', 'research', 'general']:
            identifier = 'template-' + kind
            source = self.root / 'sources' / identifier
            (source / 'content').mkdir(parents=True)
            (source / 'content/secret.md').write_text('PRIVATE_SOURCE_ONLY')
            data_dir = 'projects/' + identifier + '/test-content'
            output = self.cache / data_dir
            (output / 'page-chunks').mkdir(parents=True)
            (output / 'content.js').write_text('window.project=' + json.dumps(identifier) + ';', encoding='utf-8')
            (output / 'page-chunks/same.js').write_text('window.page=' + json.dumps(kind) + ';', encoding='utf-8')
            self.projects.append({'id': identifier, 'type': kind, 'title': kind, 'template': True,
                                  'source': str(source), 'home': 'content/首页.md',
                                  'pages': ['content/首页.md', 'content/说明.md'], 'dataDir': data_dir})
        self.manifest = {'schemaVersion': 1, 'sharedDir': 'shared/test-build', 'projects': self.projects}
        (self.cache / 'projects.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        self.registry = Registry(self.cache / '.docpro/register.json')
        self.registry.sync(self.projects)
        self.server = PreviewServer(self.cache)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={'poll_interval': .01}, daemon=True)
        self.thread.start()
        self.addCleanup(self.close_server)

    def close_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.assertFalse(self.thread.is_alive())

    def request(self, path, method='GET', data=None, headers=None, authorized=True, server=None):
        server = server or self.server
        headers = dict(headers or {})
        body = None
        if data is not None:
            body = json.dumps(data).encode()
            headers.setdefault('Content-Type', 'application/json')
        if method == 'POST' and authorized:
            headers.setdefault('X-Docpro-Token', server.token)
        connection = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=3)
        try:
            connection.request(method, path, body=body, headers=headers)
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_same_named_resources_remain_project_scoped(self):
        status, _, software = self.request('/p/template-software/page-chunks/same.js')
        self.assertEqual(status, 200)
        status, _, research = self.request('/p/template-research/page-chunks/same.js')
        self.assertEqual(status, 200)
        self.assertIn(b'software', software)
        self.assertIn(b'research', research)
        self.assertNotEqual(software, research)
        for project in self.projects:
            status, _, body = self.request('/p/' + project['id'] + '/content.js')
            self.assertEqual(status, 200)
            self.assertIn(project['id'].encode(), body)

    def test_requested_port_binds_and_occupied_port_falls_back_without_touching_owner(self):
        with socket.socket() as occupied:
            occupied.bind(('127.0.0.1', 0))
            occupied.listen()
            port = occupied.getsockname()[1]
            with PreviewServer(self.cache, port) as fallback:
                self.assertEqual(fallback.preferred_port, port)
                self.assertNotEqual(fallback.server_port, port)
                self.assertEqual(occupied.getsockname()[1], port)
                with socket.create_connection(('127.0.0.1', port), timeout=1):
                    connection, _ = occupied.accept()
                    connection.close()
        # Reuse the now-free ephemeral fixture port; never bind the live default port.
        with PreviewServer(self.cache, port) as preferred:
            self.assertEqual(preferred.server_port, port)

    def test_port_failure_other_than_address_in_use_is_not_hidden(self):
        with patch('preview_server.ThreadingHTTPServer.server_bind', side_effect=OSError(errno.EACCES, 'fixture')) as bind:
            with self.assertRaises(PermissionError):
                PreviewServer(self.cache, 9393)
            self.assertEqual(bind.call_count, 1)

    def test_shared_html_injects_only_the_selected_runtime_identity(self):
        status, headers, body = self.request('/p/template-software/')
        self.assertEqual(status, 200)
        self.assertIn('text/html', headers['Content-Type'])
        self.assertIn(b'window.DOCPRO_RUNTIME=', body)
        self.assertIn(b'template-software', body)
        self.assertNotIn(b'template-research', body)
        self.assertIn(self.server.token.encode(), body)
        status, _, common = self.request('/_reader/assets/reader.js')
        self.assertEqual((status, common), (200, b'/* common reader */'))

    def test_open_reads_latest_focus_even_after_registry_snapshot(self):
        status, _, snapshot = self.request('/api/registry')
        self.assertEqual(status, 200)
        self.assertIn(b'/open/template-software', snapshot)
        focus = route('content/说明.md', '最新章节')
        status, _, _ = self.request('/api/projects/template-software/focus', 'POST', {'focus': focus})
        self.assertEqual(status, 200)
        status, headers, _ = self.request('/open/template-software')
        self.assertEqual(status, 302)
        self.assertEqual(headers['Location'], '/p/template-software/' + focus)
        status, headers, _ = self.request('/')
        self.assertEqual((status, headers['Location']), (302, '/p/template-software/' + focus))

    def test_get_rejects_wrong_host_origin_and_cross_site(self):
        for headers in [{'Host': 'evil.example'}, {'Origin': 'https://evil.example'},
                        {'Sec-Fetch-Site': 'cross-site'}]:
            with self.subTest(headers=headers):
                status, response_headers, _ = self.request('/api/registry', headers=headers)
                self.assertEqual(status, 403)
                self.assertNotIn('Access-Control-Allow-Origin', response_headers)
        status, _, _ = self.request('/api/registry', headers={'Origin': self.server.origin})
        self.assertEqual(status, 200)

    def test_post_requires_nonce_json_and_trusted_origin(self):
        before = self.registry.path.read_bytes()
        for headers, authorized in [({}, False), ({'X-Docpro-Token': 'wrong'}, True),
                                    ({'X-Docpro-Token': '\u00e9'}, True),
                                    ({'Content-Type': 'text/plain'}, True),
                                    ({'Origin': 'https://evil.example'}, True),
                                    ({'Host': 'evil.example'}, True)]:
            with self.subTest(headers=headers, authorized=authorized):
                status, _, _ = self.request('/api/projects/template-software/focus', 'POST',
                                            {'focus': route('content/说明.md')}, headers, authorized)
                self.assertEqual(status, 403)
        self.assertEqual(self.registry.path.read_bytes(), before)

    def test_labels_use_authenticated_local_writes_and_hide_private_state(self):
        url = '/api/projects/template-software/labels'
        doc = 'content/说明.md'
        mark = dict(read=True, star=True, color='blue', rev='a' * 32)
        body = dict(document=doc, mark=dict(expect='', next=mark))
        before = self.registry.path.read_bytes()
        self.assertEqual(self.request(url, 'POST', body, authorized=False)[0], 403)
        self.assertEqual(self.request(url, 'POST', body, {'Origin': 'https://other.example'})[0], 403)
        self.assertEqual(self.request(url, 'POST', dict(body, document='content/secret.md'))[0], 409)
        self.assertEqual(self.registry.path.read_bytes(), before)
        self.assertEqual(self.request(url, 'POST', body)[0], 200)
        self.assertEqual(self.request(url, 'POST', body)[0], 409)
        result = json.loads(self.request(url, 'POST', {'inspect': doc})[2])
        self.assertEqual(result['mark'], mark)
        for path in ['/api/registry', '/p/template-software/', '/p/template-software/content.js']:
            data = self.request(path)[2]
            self.assertNotIn(b'documentLabels', data)
            self.assertNotIn(mark['rev'].encode(), data)

    def test_shared_directory_cannot_be_repointed_to_private_cache(self):
        self.manifest['sharedDir'] = '.docpro'
        (self.cache / 'projects.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        status, _, body = self.request('/_reader/register.json')
        self.assertEqual(status, 409)
        self.assertNotIn(b'lastProject', body)

    def test_generation_assets_are_cached_but_html_and_registry_are_not(self):
        version = 'a' * 64
        prior = self.cache / 'shared' / version / 'assets'
        prior.mkdir(parents=True)
        (prior / 'reader-old.js').write_text('/* previous shared build */')
        status, headers, body = self.request('/_reader/' + version + '/assets/reader-old.js')
        self.assertEqual((status, body), (200, b'/* previous shared build */'))
        self.assertIn('immutable', headers['Cache-Control'])
        current_version = 'b' * 64
        current = self.cache / 'shared' / current_version
        (current / 'assets').mkdir(parents=True)
        (current / 'assets/reader-old.js').write_text('/* current shared build */')
        (current / 'index.html').write_text('<html><head></head><body>current reader</body></html>')
        self.manifest['sharedDir'] = 'shared/' + current_version
        (self.cache / 'projects.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        # A pre-rebuild tab keeps loading its pinned frontend, regardless of the new manifest.
        self.assertEqual(self.request('/_reader/' + version + '/assets/reader-old.js')[2],
                         b'/* previous shared build */')
        self.assertEqual(self.request('/_reader/' + current_version + '/assets/reader-old.js')[2],
                         b'/* current shared build */')
        for path in ['/p/template-software/', '/api/registry', '/p/template-software/content.js']:
            with self.subTest(path=path):
                status, headers, _ = self.request(path)
                self.assertEqual(status, 200)
                self.assertEqual(headers['Cache-Control'], 'no-store')

    def test_old_hash_chunks_fall_back_only_within_the_same_project(self):
        old_generation = 'c' * 64
        chunk_hash = 'd' * 64
        software = self.cache / 'projects/template-software' / old_generation / 'page-chunks'
        research = self.cache / 'projects/template-research' / old_generation / 'page-chunks'
        software.mkdir(parents=True)
        research.mkdir(parents=True)
        (software / (chunk_hash + '.js')).write_text('software old page')
        (research / (chunk_hash + '.js')).write_text('research old page')
        for identifier, expected in [('template-software', b'software old page'),
                                     ('template-research', b'research old page')]:
            status, headers, body = self.request('/p/' + identifier + '/page-chunks/' + chunk_hash + '.js')
            self.assertEqual((status, body), (200, expected))
            self.assertIn('immutable', headers['Cache-Control'])
        status, _, body = self.request('/p/template-general/page-chunks/' + chunk_hash + '.js')
        self.assertEqual(status, 404)
        self.assertNotIn(b'old page', body)

    def attachment(self, extension, body):
        relative = 'assets/' + 'e' * 64 + '.' + extension
        filename = self.cache / self.projects[0]['dataDir'] / relative
        filename.parent.mkdir(exist_ok=True)
        filename.write_bytes(body)
        return filename, '/p/template-software/' + relative

    def test_raw_media_routes_stream_bounded_reads_with_correct_mime(self):
        payload = bytes(range(256)) * 1024
        for extension, mime in [('mp4', 'video/mp4'), ('pdf', 'application/pdf')]:
            with self.subTest(extension=extension):
                filename, url = self.attachment(extension, payload)
                reads = []
                real_open = Path.open

                def open_spy(path, *args, **kwargs):
                    stream = real_open(path, *args, **kwargs)
                    if path == filename:
                        real_read = stream.read

                        def bounded_read(size=-1):
                            self.assertGreater(size, 0)
                            self.assertLessEqual(size, 64 * 1024)
                            reads.append(size)
                            return real_read(size)

                        stream.read = bounded_read
                    return stream

                with patch.object(Path, 'open', open_spy), patch.object(
                        Path, 'read_bytes', side_effect=AssertionError('whole-file read is forbidden')):
                    status, headers, body = self.request(url)
                    self.assertEqual((status, body), (200, payload))
                    self.assertEqual(headers['Content-Type'], mime)
                    self.assertEqual(headers['Content-Length'], str(len(payload)))
                    self.assertEqual(headers['Accept-Ranges'], 'bytes')
                    self.assertIn('immutable', headers['Cache-Control'])
                    self.assertEqual(len(reads), 4)
                    status, headers, body = self.request(url, headers={'Range': 'bytes=65530-65540'})
                    self.assertEqual((status, body), (206, payload[65530:65541]))
                    self.assertEqual(headers['Content-Range'], 'bytes 65530-65540/262144')
                    self.assertEqual(headers['Content-Length'], '11')

    def test_single_byte_ranges_and_unsatisfiable_ranges(self):
        _, url = self.attachment('pdf', b'0123456789')
        for byte_range, expected, content_range in [
                ('bytes=2-5', b'2345', 'bytes 2-5/10'),
                ('bytes=5-', b'56789', 'bytes 5-9/10'),
                ('bytes=-3', b'789', 'bytes 7-9/10'),
                ('bytes=8-99', b'89', 'bytes 8-9/10'),
                ('bytes=-99', b'0123456789', 'bytes 0-9/10')]:
            with self.subTest(byte_range=byte_range):
                status, headers, body = self.request(url, headers={'Range': byte_range})
                self.assertEqual((status, body), (206, expected))
                self.assertEqual(headers['Content-Range'], content_range)
                self.assertEqual(headers['Content-Length'], str(len(expected)))
        for byte_range in ['bytes=10-', 'bytes=5-2', 'bytes=-0']:
            with self.subTest(byte_range=byte_range):
                status, headers, body = self.request(url, headers={'Range': byte_range})
                self.assertEqual((status, body), (416, b''))
                self.assertEqual(headers['Content-Range'], 'bytes */10')
                self.assertEqual(headers['Content-Length'], '0')
                self.assertEqual(headers['Accept-Ranges'], 'bytes')

    def test_file_head_and_unsupported_ranges_return_full_metadata(self):
        _, url = self.attachment('mp4', b'0123456789')
        for headers in [{}, {'Range': 'bytes=2-5'}, {'Range': 'bytes=100-'}]:
            status, response, body = self.request(url, method='HEAD', headers=headers)
            self.assertEqual((status, body), (200, b''))
            self.assertEqual(response['Content-Length'], '10')
            self.assertEqual(response['Content-Type'], 'video/mp4')
            self.assertNotIn('Content-Range', response)
        for headers in [{'Range': 'items=0-1'}, {'Range': 'bytes=0-1,4-5'},
                        {'Range': 'bytes=-'}, {'Range': 'bytes=1-2', 'If-Range': 'old-validator'}]:
            status, response, body = self.request(url, headers=headers)
            self.assertEqual((status, body), (200, b'0123456789'))
            self.assertNotIn('Content-Range', response)

    def test_empty_asset_and_previous_generation_binary(self):
        filename, url = self.attachment('pdf', b'')
        status, headers, body = self.request(url)
        self.assertEqual((status, headers['Content-Length'], body), (200, '0', b''))
        status, headers, body = self.request(url, headers={'Range': 'bytes=0-'})
        self.assertEqual((status, headers['Content-Range'], body), (416, 'bytes */0', b''))
        previous = self.cache / 'projects/template-software' / ('c' * 64) / 'assets' / filename.name
        previous.parent.mkdir(parents=True)
        filename.rename(previous)
        previous.write_bytes(b'%PDF-previous')
        status, headers, body = self.request(url, headers={'Range': 'bytes=0-3'})
        self.assertEqual((status, body), (206, b'%PDF'))
        self.assertIn('immutable', headers['Cache-Control'])
        self.assertEqual(self.request(url.replace('template-software', 'template-research'))[0], 404)

    def test_runtime_profile_serves_the_same_streaming_media_routes(self):
        _, video = self.attachment('mp4', b'0123456789')
        _, pdf = self.attachment('pdf', b'%PDF-test')
        (self.cache / '.managed').write_text(RUNTIME_MARKER, encoding='utf-8')
        Registry(self.cache / 'register.json').sync_projects(self.projects)
        with PreviewServer(self.cache) as runtime:
            thread = threading.Thread(target=runtime.serve_forever, kwargs={'poll_interval': .01}, daemon=True)
            thread.start()
            try:
                self.assertEqual(runtime.identity, RUNTIME_IDENTITY)
                status, headers, body = self.request(video, headers={'Range': 'bytes=3-6'}, server=runtime)
                self.assertEqual((status, body), (206, b'3456'))
                self.assertEqual(headers['Content-Type'], 'video/mp4')
                status, headers, body = self.request(pdf, method='HEAD', server=runtime)
                self.assertEqual((status, body), (200, b''))
                self.assertEqual(headers['Content-Type'], 'application/pdf')
                self.assertEqual(headers['Content-Length'], '9')
            finally:
                runtime.shutdown()
                thread.join(3)

    def test_process_start_is_reused_and_stop_cleans_only_its_runtime(self):
        (self.cache / 'logs').mkdir()
        (self.cache / '.managed').write_text('cfushn_docpro generated preview v1')
        children = []
        real_popen = subprocess.Popen

        def spawn(*args, **kwargs):
            process = real_popen(*args, **kwargs)
            children.append(process)
            return process

        def cleanup():
            if service_status(self.cache):
                stop_service(self.cache)
            for process in children:
                process.wait(timeout=3)

        self.addCleanup(cleanup)
        with patch('preview_server.subprocess.Popen', side_effect=spawn) as launch:
            first = start_service(self.cache)
            second = start_service(self.cache)
            self.assertEqual(first['pid'], second['pid'])
            self.assertNotEqual(first['pid'], os.getpid())
            self.assertEqual(launch.call_count, 1)
            self.assertEqual(service_status(self.cache)['pid'], first['pid'])
            stop_service(self.cache)
        self.assertIsNone(service_status(self.cache))
        self.assertFalse((self.cache / 'runtime.json').exists())
        children[0].wait(timeout=3)
        self.assertEqual(children[0].returncode, 0)
        # The independent in-process fixture server is still alive, proving stop was scoped.
        self.assertEqual(self.request('/api/health')[0], 200)

    def test_traversal_encoded_paths_and_symlinks_are_not_served(self):
        secret = self.root / 'secret.txt'
        secret.write_text('DO_NOT_SERVE_THIS')
        assets = self.cache / 'shared/test-build/assets'
        if os.name == 'nt':
            # Directory junctions work without Developer Mode or administrator privileges.
            import _winapi
            _winapi.CreateJunction(str(self.root), str(assets / 'outside'))
        else:
            (assets / 'link.js').symlink_to(secret)
            (assets / 'outside').symlink_to(self.root, target_is_directory=True)
        for path in ['/_reader/assets/outside/secret.txt', '/_reader/../.docpro/register.json', '/_reader/%2e%2e/.docpro/register.json',
                     '/_reader/assets/%2e%2e/%2e%2e/projects.json', '/_reader/assets/%00',
                     '/_reader/assets/link.js', '/_reader/assets/%5c..%5csecret.txt',
                     '/p/template-software/page-chunks/../../../projects.json',
                     '/p/template-software/page-chunks/%2e%2e/%2e%2e/.docpro/register.json']:
            with self.subTest(path=path):
                status, _, body = self.request(path)
                self.assertGreaterEqual(status, 400)
                self.assertNotIn(b'DO_NOT_SERVE_THIS', body)

    def test_static_routes_do_not_expose_registry_or_source(self):
        for path in ['/.docpro/register.json', '/projects.json', '/runtime.json',
                     '/p/template-software/.docpro/register.json',
                     '/p/template-software/content/secret.md', '/p/template-software/docpro.config.json']:
            with self.subTest(path=path):
                status, _, body = self.request(path)
                self.assertGreaterEqual(status, 400)
                self.assertNotIn(b'PRIVATE_SOURCE_ONLY', body)

    def test_open_content_uses_registered_source_not_client_path(self):
        with patch('preview_server.sys.platform', 'darwin'), patch('preview_server.subprocess.run') as run:
            status, _, body = self.request('/api/projects/template-software/open-content', 'POST',
                                           {'path': '/unexpected/path', 'command': 'unexpected'})
            self.assertEqual(status, 200, body)
            run.assert_called_once()
            self.assertEqual(run.call_args.args[0], ['/usr/bin/open', str(Path(self.projects[0]['source']) / 'content')])
            self.assertTrue(run.call_args.kwargs['check'])
            self.assertNotIn('shell', run.call_args.kwargs)
            status, _, _ = self.request('/api/projects/unknown/open-content', 'POST', {})
            self.assertEqual(status, 404)
            self.assertEqual(run.call_count, 1)

    def test_content_symlink_and_unregistered_project_are_not_opened(self):
        directory = Path(self.projects[0]['source']) / 'content'
        directory.rename(directory.with_name('content-original'))
        if os.name == 'nt':
            import _winapi
            _winapi.CreateJunction(str(self.root), str(directory))
        else:
            directory.symlink_to(self.root, target_is_directory=True)
        with patch('preview_server.subprocess.run') as run:
            self.assertEqual(self.request('/api/projects/template-software/open-content', 'POST', {})[0], 409)
            run.assert_not_called()
        value = json.loads(self.registry.path.read_text(encoding='utf-8'))
        value['nodes'] = value['nodes'][1:]
        self.registry.path.write_text(json.dumps(value), encoding='utf-8')
        with patch('preview_server.subprocess.run') as run:
            self.assertEqual(self.request('/api/projects/template-software/open-content', 'POST', {})[0], 404)
            run.assert_not_called()

    def test_open_typora_passes_project_then_current_file_as_separate_arguments(self):
        project = self.projects[0]
        filename = Path(project['source']) / 'content/说明.md'
        filename.write_text('# 原文', encoding='utf-8')
        with patch('preview_server.sys.platform', 'darwin'), patch('preview_server.subprocess.run') as run:
            status, _, body = self.request('/api/projects/template-software/open-typora', 'POST',
                                           {'document': 'content/说明.md', 'path': '/ignored-client-path'})
            self.assertEqual(status, 200, body)
            self.assertEqual(run.call_args.args[0], ['/usr/bin/open', '-a', 'Typora', project['source'], str(filename)])
            self.assertNotIn('shell', run.call_args.kwargs)
        self.assertEqual(filename.read_text(encoding='utf-8'), '# 原文')

    def test_open_typora_plain_markdown_and_generated_page(self):
        project = self.projects[0]
        project.update(mode='documents', home='generated/home.md', pages=['generated/home.md', '深层目录/笔记 空格\'引号.MD'])
        filename = Path(project['source']) / project['pages'][1]
        filename.parent.mkdir()
        filename.write_text('原文', encoding='utf-8')
        payload = {'pages': [{'id': project['home'], 'generated': True}, {'id': project['pages'][1], 'generated': False}]}
        (self.cache / project['dataDir'] / 'content.js').write_text('window.DOCPRO_CONTENT=' + json.dumps(payload) + ';\n', encoding='utf-8')
        (self.cache / 'projects.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        with patch('preview_server.sys.platform', 'darwin'), patch('preview_server.subprocess.run') as run:
            status, _, body = self.request('/api/projects/template-software/open-typora', 'POST', {'document': project['pages'][1]})
            self.assertEqual(status, 200, body)
            self.assertEqual(run.call_args.args[0], ['/usr/bin/open', '-a', 'Typora', project['source'], str(filename)])
            status, _, body = self.request('/api/projects/template-software/open-typora', 'POST', {'document': project['home']})
            self.assertEqual(status, 200, body)
            self.assertEqual(run.call_args.args[0], ['/usr/bin/open', '-a', 'Typora', project['source']])
        self.assertFalse((Path(project['source']) / 'generated').exists())

    def test_open_typora_rejects_unavailable_document_and_reports_launch_failure(self):
        with patch('preview_server.sys.platform', 'darwin'), patch('preview_server.subprocess.run') as run:
            for document in [None, '../other.md', 'content/secret.md', 'content/说明.md']:
                status, _, _ = self.request('/api/projects/template-software/open-typora', 'POST', {'document': document})
                self.assertEqual(status, 409)
            run.assert_not_called()
            (Path(self.projects[0]['source']) / 'content/说明.md').write_text('原文', encoding='utf-8')
            run.side_effect = subprocess.CalledProcessError(1, 'open')
            self.assertEqual(self.request('/api/projects/template-software/open-typora', 'POST', {'document':'content/说明.md'})[0], 409)
        with patch('preview_server.sys.platform', 'win32'), patch('native_platform.find_typora', return_value=None), \
                patch('preview_server.subprocess.Popen') as run:
            self.assertEqual(self.request('/api/projects/template-software/open-typora', 'POST', {'document':'content/说明.md'})[0], 409)
            run.assert_not_called()

    def test_corrupt_registry_is_reported_without_overwriting_it(self):
        self.registry.path.write_text('{broken')
        before = self.registry.path.read_bytes()
        self.assertEqual(self.request('/api/registry')[0], 409)
        self.assertEqual(self.request('/open/template-software')[0], 409)
        self.assertEqual(self.request('/api/projects/template-software/focus', 'POST', {'focus': route()})[0], 409)
        self.assertEqual(self.registry.path.read_bytes(), before)
        # Reading already-built documents does not depend on parsing the registry.
        self.assertEqual(self.request('/p/template-software/')[0], 200)

    def test_missing_source_is_unavailable_without_registration_loss(self):
        before = self.registry.path.read_bytes()
        shutil.rmtree(Path(self.projects[0]['source']))
        status, _, body = self.request('/api/registry')
        self.assertEqual(status, 200)
        node = json.loads(body)['nodes'][0]
        self.assertFalse(node['available'])
        self.assertIsNone(node['url'])
        self.assertEqual(self.request('/open/template-software')[0], 404)
        self.assertEqual(self.registry.path.read_bytes(), before)

    def test_reset_focus_returns_current_home_and_keeps_missing_registrations(self):
        current = self.projects[2]
        current['home'] = 'content/科研起点.md'
        current['pages'].append(current['home'])
        (self.cache / 'projects.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        for project in self.projects:
            self.registry.update_focus(project['id'], route('content/说明.md', '旧位置'), self.projects)
        value = json.loads(self.registry.path.read_text(encoding='utf-8'))
        unknown = {'id': '99', 'name': '暂缺项目', 'desc': '保留登记', 'child': [],
                   'path': str(self.root / 'missing-project'), 'focus': route('content/旧首页.md')}
        value['nodes'].append(unknown)
        self.registry.path.write_text(json.dumps(value), encoding='utf-8')
        shutil.rmtree(self.projects[1]['source'])
        status, _, body = self.request('/api/projects/template-research/reset-focus', 'POST', {})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {'ok': True, 'url': '/p/template-research/' + route(current['home'])})
        reset = json.loads(self.registry.path.read_text(encoding='utf-8'))
        self.assertEqual(reset['lastProject'], current['source'])
        self.assertEqual([n['focus'] for n in reset['nodes'][:-1]], [route(p['home']) for p in self.projects])
        self.assertEqual(reset['nodes'][-1], {**unknown, 'focus': ''})
        self.assertEqual(self.request('/')[1]['Location'], '/p/template-research/' + route(current['home']))

    def test_reset_focus_requires_existing_write_guards_and_empty_body(self):
        self.registry.update_focus('template-software', route('content/说明.md'), self.projects)
        before = self.registry.path.read_bytes()
        for headers, authorized in [({}, False), ({'X-Docpro-Token': 'wrong'}, True),
                                    ({'Origin': 'https://evil.example'}, True),
                                    ({'Host': 'evil.example'}, True), ({'Content-Type': 'text/plain'}, True)]:
            with self.subTest(headers=headers, authorized=authorized):
                status, _, _ = self.request('/api/projects/template-software/reset-focus', 'POST', {}, headers, authorized)
                self.assertEqual(status, 403)
                self.assertEqual(self.registry.path.read_bytes(), before)
        self.assertEqual(self.request('/api/projects/template-software/reset-focus', 'POST', {'path': '/unexpected'})[0], 409)
        self.assertEqual(self.request('/api/projects/unknown/reset-focus', 'POST', {})[0], 404)
        self.assertEqual(self.registry.path.read_bytes(), before)
        value = json.loads(before)
        value['nodes'] = value['nodes'][1:]
        self.registry.path.write_text(json.dumps(value), encoding='utf-8')
        before = self.registry.path.read_bytes()
        self.assertEqual(self.request('/api/projects/template-software/reset-focus', 'POST', {})[0], 404)
        self.assertEqual(self.registry.path.read_bytes(), before)

    def test_reset_focus_reports_commit_failure_without_partial_clear(self):
        for project in self.projects:
            self.registry.update_focus(project['id'], route('content/说明.md'), self.projects)
        before = self.registry.path.read_bytes()
        with patch('preview_registry.os.replace', side_effect=OSError('simulated commit failure')):
            self.assertEqual(self.request('/api/projects/template-research/reset-focus', 'POST', {})[0], 409)
        self.assertEqual(self.registry.path.read_bytes(), before)
        self.registry.path.write_text('{broken')
        self.assertEqual(self.request('/api/projects/template-software/reset-focus', 'POST', {})[0], 409)
        self.assertEqual(self.registry.path.read_text(encoding='utf-8'), '{broken')

    def runtime_fixture(self):
        runtime = self.root / 'runtime'
        (runtime / 'logs').mkdir(parents=True)
        (runtime / 'service').mkdir()
        (runtime / '.managed').write_text(RUNTIME_MARKER, encoding='utf-8')
        (runtime / 'projects.json').write_text(json.dumps({'schemaVersion': 1, 'sharedDir': 'shared/empty', 'projects': []}), encoding='utf-8')
        Registry(runtime / 'register.json').sync_projects([])
        scripts = Path(__file__).resolve().parent
        for name in SERVICE_FILES:
            shutil.copy2(scripts / name, runtime / 'service' / name)
        return runtime

    def test_runtime_profile_uses_own_registry_and_empty_root_is_html(self):
        runtime = self.runtime_fixture()
        # A conflicting preview-shaped file must not be selected in production mode.
        (runtime / '.docpro').mkdir()
        (runtime / '.docpro/register.json').write_text('{not the production register')
        with PreviewServer(runtime) as server:
            thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': .01}, daemon=True)
            thread.start()
            try:
                self.assertEqual(server.registry.path, runtime / 'register.json')
                status, headers, body = self.request('/', server=server)
                self.assertEqual(status, 200)
                self.assertIn('text/html', headers['Content-Type'])
                self.assertIn('尚未注册文档项目', body.decode())
                self.assertNotIn('Location', headers)
                status, _, body = self.request('/api/registry', server=server)
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(body)['nodes'], [])
                health = json.loads(self.request('/api/health', server=server)[2])
                self.assertEqual(health['identity'], RUNTIME_IDENTITY)
                self.assertEqual(health['backendVersion'], BACKEND_VERSION)
            finally:
                server.shutdown()
                thread.join(3)
        self.assertEqual(self.server.registry.path, self.cache / '.docpro/register.json')
        self.assertEqual(json.loads(self.request('/api/health')[2])['identity'], IDENTITY)
        self.assertEqual((runtime / '.docpro/register.json').read_text(encoding='utf-8'), '{not the production register')

    def test_runtime_copied_service_is_reused_then_gracefully_updated_without_touching_preview(self):
        runtime = self.runtime_fixture()
        children = []
        real_popen = subprocess.Popen

        def spawn(*args, **kwargs):
            process = real_popen(*args, **kwargs)
            children.append(process)
            return process

        def cleanup():
            if service_status(runtime):
                stop_service(runtime)
            for process in children:
                process.wait(timeout=3)

        self.addCleanup(cleanup)
        with patch('preview_server.subprocess.Popen', side_effect=spawn) as launch:
            first = start_service(runtime)
            self.assertEqual(first['identity'], RUNTIME_IDENTITY)
            self.assertEqual(launch.call_args.args[0][2], str(runtime / 'service/preview_server.py'))
            self.assertEqual(first['backendVersion'], backend_version(runtime / 'service/preview_server.py'))
            self.assertEqual(start_service(runtime)['pid'], first['pid'])
            self.assertEqual(launch.call_count, 1)
            copied_registry = runtime / 'service/preview_registry.py'
            copied_registry.write_text(copied_registry.read_text(encoding='utf-8') + '\n# isolated version update fixture\n', encoding='utf-8')
            self.assertEqual(service_status(runtime)['backendVersion'], first['backendVersion'])
            second = start_service(runtime)
            self.assertNotEqual(first['pid'], second['pid'])
            self.assertNotEqual(first['backendVersion'], second['backendVersion'])
            self.assertEqual(second['backendVersion'], backend_version(runtime / 'service/preview_server.py'))
            self.assertEqual(launch.call_count, 2)
            children[0].wait(timeout=3)
            self.assertEqual(children[0].returncode, 0)
            self.assertEqual(self.request('/api/health')[0], 200)
            stop_service(runtime)
        self.assertFalse((runtime / 'runtime.json').exists())
        self.assertTrue((runtime / 'register.json').is_file())
        self.assertEqual(self.request('/api/health')[0], 200)

    def test_status_rejects_foreign_profile_directory_or_pid(self):
        runtime = {'identity': IDENTITY, 'url': self.server.origin + '/', 'pid': os.getpid(), 'token': self.server.token}
        (self.cache / 'runtime.json').write_text(json.dumps(runtime), encoding='utf-8')
        healthy = {'identity': IDENTITY, 'cache': str(self.cache), 'pid': os.getpid(), 'backendVersion': BACKEND_VERSION}
        for foreign in [{**healthy, 'identity': RUNTIME_IDENTITY}, {**healthy, 'cache': str(self.root)},
                        {**healthy, 'pid': os.getpid() + 1000}]:
            with patch('preview_server.local_request', return_value=foreign):
                self.assertIsNone(service_status(self.cache))
        with patch('preview_server.local_request', return_value={k: v for k, v in healthy.items() if k != 'backendVersion'}):
            self.assertIsNone(service_status(self.cache)['backendVersion'])

    def test_unknown_profile_is_rejected_without_using_either_registry(self):
        (self.cache / '.managed').write_text('unrelated directory')
        before = self.registry.path.read_bytes()
        with self.assertRaisesRegex(ValueError, '受管'):
            PreviewServer(self.cache)
        with patch('preview_server.subprocess.Popen') as spawn:
            with self.assertRaises(ValueError):
                start_service(self.cache)
            spawn.assert_not_called()
        self.assertEqual(before, self.registry.path.read_bytes())


if __name__ == '__main__':
    unittest.main()
