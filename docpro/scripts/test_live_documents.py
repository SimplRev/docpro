"""Real Node metadata + HTTP source reads, without writing a content package."""
import http.client
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.parse import quote

from live_documents import LiveDocuments, reader_query
from preview_registry import Registry
from preview_server import PreviewServer, RUNTIME_MARKER

SKILL = Path(__file__).resolve().parent.parent


class LiveReadingTests(unittest.TestCase):
    def setUp(self):
        (SKILL / '.work').mkdir(exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix='live-test-', dir=SKILL / '.work'))
        self.addCleanup(shutil.rmtree, self.root)
        self.source = self.root / 'notes'
        self.source.mkdir()
        (self.source / '笔记.md').write_text('# 第一版\n\n旧内容\n', encoding='utf-8')
        (self.source / 'photo.svg').write_text('<svg>before</svg>')
        (self.source / 'knowledge').mkdir()
        (self.source / 'knowledge/skip.md').write_text('排除内容', encoding='utf-8')
        self.cache = self.root / 'runtime'
        shared = self.cache / 'shared/test'
        shared.mkdir(parents=True)
        (shared / 'index.html').write_text('<html><head></head></html>')
        (self.cache / '.managed').write_text(RUNTIME_MARKER, encoding='utf-8')
        self.helper = {'node': shutil.which('node'), 'script': str(SKILL / 'assets/reader/scripts/live-content.mjs')}
        project = {'id': 'notes', 'readingId': 'notes', 'title': '笔记', 'type': 'general',
                   'source': str(self.source), 'mode': 'documents', 'ignore': ['knowledge'], 'live': True}
        self.project = LiveDocuments(self.cache, self.helper).descriptor(project)
        self.manifest = {'schemaVersion': 1, 'sharedDir': 'shared/test', 'liveReader': self.helper, 'projects': [self.project]}
        (self.cache / 'projects.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        self.registry = Registry(self.cache / 'register.json')
        self.registry.sync_projects([self.project])
        self.server = PreviewServer(self.cache)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={'poll_interval': .01}, daemon=True)
        self.thread.start()
        self.addCleanup(self.close)

    def test_new_reader_version_invalidates_catalogs_even_with_the_same_helper_path(self):
        original = self.server.documents(self.manifest)
        original.catalog(self.project)
        self.assertIs(self.server.documents(self.manifest), original)
        updated = {**self.manifest, 'sharedDir': 'shared/updated'}
        replacement = self.server.documents(updated)
        self.assertIsNot(replacement, original)
        self.assertIs(replacement.cached_descriptor(self.project), self.project)
        self.assertIs(self.server.documents(updated), replacement)

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(2)

    def request(self, relative, method='GET', data=None, headers=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=20)
        headers = dict(headers or {})
        if data is not None:
            headers.update({'Content-Type': 'application/json', 'X-Docpro-Token': self.server.token})
        try:
            connection.request(method, relative, body=json.dumps(data) if data is not None else None, headers=headers)
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def metadata(self):
        status, headers, body = self.request('/p/notes/content.js')
        self.assertEqual(status, 200, body.decode())
        self.assertEqual(headers['Cache-Control'], 'no-store')
        return json.loads(body.decode().removeprefix('window.DOCPRO_CONTENT=').strip().removesuffix(';'))

    def test_refresh_reads_changed_text_directory_assets_and_search_without_packages(self):
        before = {p.relative_to(self.source): p.read_bytes() for p in self.source.rglob('*') if p.is_file()}
        initial = self.metadata()
        self.assertTrue(initial['live'])
        self.assertTrue(all('markdown' not in page for page in initial['pages']))
        self.assertNotIn('knowledge/skip.md', [p['id'] for p in initial['pages']])
        document = '/p/notes/live/document/' + quote('笔记.md', safe='')
        self.assertEqual(self.request(document)[2], before[Path('笔记.md')])
        self.assertIn('旧内容', self.request('/p/notes/live/search')[2].decode())
        self.assertEqual({p.relative_to(self.source): p.read_bytes() for p in self.source.rglob('*') if p.is_file()}, before)
        (self.source / '笔记.md').write_text('# 第二版\n\n保存后新内容\n', encoding='utf-8')
        (self.source / '新目录').mkdir()
        (self.source / '新目录/新增.md').write_text('# 新增\n新增可检索', encoding='utf-8')
        (self.source / 'photo.svg').write_text('<svg>after</svg>')
        refreshed = self.metadata()
        self.assertIn('新目录/新增.md', [p['id'] for p in refreshed['pages']])
        self.assertEqual(self.request(document)[2], (self.source / '笔记.md').read_bytes())
        asset = '/p/notes/' + refreshed['assets']['photo.svg']['url']
        self.assertNotEqual(initial['assets']['photo.svg']['url'], refreshed['assets']['photo.svg']['url'])
        self.assertEqual(self.request(asset)[2], b'<svg>after</svg>')
        status, headers, body = self.request(asset, headers={'Range': 'bytes=5-9'})
        self.assertEqual((status, body, headers['Cache-Control']), (206, b'after', 'no-store'))
        search = self.request('/p/notes/live/search')[2].decode()
        self.assertIn('保存后新内容', search)
        self.assertIn('新增可检索', search)
        self.assertNotIn('旧内容', search)
        self.assertFalse((self.cache / 'projects').exists())
        self.assertFalse((self.source / '.docpro').exists())

    def test_rename_delete_and_ignore_change_are_observed_on_refresh(self):
        self.metadata()
        (self.source / '笔记.md').rename(self.source / '改名.md')
        pages = [p['id'] for p in self.metadata()['pages']]
        self.assertNotIn('笔记.md', pages)
        self.assertIn('改名.md', pages)
        (self.source / '改名.md').unlink()
        self.assertNotIn('改名.md', [p['id'] for p in self.metadata()['pages']])
        registry = json.loads(self.registry.path.read_text(encoding='utf-8'))
        registry['nodes'][0]['ignore'] = []
        self.registry.path.write_text(json.dumps(registry), encoding='utf-8')
        self.assertIn('knowledge/skip.md', [p['id'] for p in self.metadata()['pages']])

    def test_typora_uses_original_and_metadata_is_not_rebuilt_for_each_asset(self):
        self.metadata()
        with patch('live_documents.reader_query', side_effect=AssertionError('unexpected metadata rebuild')):
            self.assertEqual(self.request('/p/notes/live/asset/photo.svg')[0], 200)
            with patch('preview_server.subprocess.run') as opener, patch('preview_server.sys.platform', 'darwin'):
                status, _, body = self.request('/api/projects/notes/open-typora', 'POST', {'document': '笔记.md'})
                self.assertEqual(status, 200, body)
                self.assertEqual(opener.call_args.args[0], ['/usr/bin/open', '-a', 'Typora', str(self.source), str(self.source / '笔记.md')])

    def test_slow_search_does_not_block_another_project_or_repeat_indexing(self):
        other = self.root / 'other'
        other.mkdir()
        (other / 'second.md').write_text('# 第二个项目', encoding='utf-8')
        project = {**self.project, 'id': 'other', 'readingId': 'other', 'source': str(other)}
        self.manifest['projects'].append(project)
        self.registry.sync_projects(self.manifest['projects'])
        (self.cache / 'projects.json').write_text(json.dumps(self.manifest), encoding='utf-8')
        self.metadata()
        started, release = threading.Event(), threading.Event()
        queries = []

        def query(helper, request):
            if request.get('action') == 'search':
                queries.append(request['cacheDir'])
                started.set()
                if not release.wait(12):
                    raise AssertionError('indexing was never released')
            return reader_query(helper, request)

        with patch('live_documents.reader_query', side_effect=query), ThreadPoolExecutor(3) as pool:
            first = pool.submit(self.request, '/p/notes/live/search')
            try:
                self.assertTrue(started.wait(5))
                duplicate = pool.submit(self.request, '/p/notes/live/search')
                other_page = pool.submit(self.request, '/p/other/content.js')
                status, _, script = other_page.result(timeout=5)
                self.assertEqual(status, 200)
                self.assertIn(b'second.md', script)
                self.assertFalse(first.done())
            finally:
                release.set()
            status, _, body = first.result()
            self.assertEqual(status, 200)
            self.assertEqual(duplicate.result()[2], body)
            self.assertEqual(len(queries), 1)

    def test_unchanged_refresh_and_search_reuse_memory_but_saved_files_invalidate(self):
        self.metadata()
        self.request('/p/notes/live/search')
        with patch('live_documents.reader_query', wraps=reader_query) as query:
            self.metadata()
            self.request('/p/notes/live/search')
            self.assertEqual(query.call_count, 0)
            # Editors may atomically replace a file while retaining size and mtime.
            note = self.source / '笔记.md'
            stat = note.stat()
            temporary = self.source / '.save.md'
            temporary.write_text(note.read_text(encoding='utf-8').replace('旧内容', '新内容'), encoding='utf-8')
            os.utime(temporary, ns=(stat.st_atime_ns, stat.st_mtime_ns))
            temporary.replace(note)
            self.metadata()
            self.assertEqual(query.call_count, 1)
            self.assertIn('新内容', self.request('/p/notes/live/search')[2].decode())
            self.assertEqual(query.call_count, 2)
            self.metadata()
            self.request('/p/notes/live/search')
            self.assertEqual(query.call_count, 2)

    def test_empty_directories_and_source_options_invalidate_but_ignored_files_do_not(self):
        self.metadata()
        with patch('live_documents.reader_query', wraps=reader_query) as query:
            (self.source / 'knowledge/skip.md').write_text('排除目录内的修改', encoding='utf-8')
            (self.source / '.hidden.md').write_text('隐藏文件', encoding='utf-8')
            self.metadata()
            self.assertEqual(query.call_count, 0)
            (self.source / '空文件夹').mkdir()
            self.assertIn('空文件夹', str(self.metadata()['config']['tree']))
            self.assertEqual(query.call_count, 1)
            (self.source / '空文件夹').rmdir()
            self.assertNotIn('空文件夹', str(self.metadata()['config']['tree']))
            self.assertEqual(query.call_count, 2)
        reader = LiveDocuments(self.cache, self.helper)
        reader.catalog(self.project)
        renamed = {**self.project, 'title': '新项目别名'}
        self.assertIs(reader.cached_descriptor(renamed), renamed)
        self.assertEqual(reader.catalog(renamed)['payload']['config']['project']['title'], '新项目别名')

    def test_failed_refresh_is_retried_without_poisoning_cached_catalog(self):
        reader = LiveDocuments(self.cache, self.helper)
        previous = reader.catalog(self.project)
        (self.source / '新增.md').write_text('新增内容', encoding='utf-8')
        with patch('live_documents.reader_query', side_effect=ValueError('fixture error')):
            with self.assertRaisesRegex(ValueError, 'fixture error'):
                reader.catalog(self.project, refresh=True)
        self.assertIs(reader.catalog(self.project), previous)
        self.assertNotIn('新增.md', reader.cached_descriptor(self.project)['pages'])
        updated = reader.catalog(self.project, refresh=True)
        self.assertIn('新增.md', updated['files'])
        with patch('live_documents.reader_query', side_effect=AssertionError('unexpected rebuild')):
            self.assertIs(reader.catalog(self.project, refresh=True), updated)

    def test_save_during_metadata_read_is_detected_on_next_refresh(self):
        reader = LiveDocuments(self.cache, self.helper)
        def save_after_read(helper, request):
            model = reader_query(helper, request)
            (self.source / '新增.md').write_text('读取目录期间保存的新文档', encoding='utf-8')
            return model
        with patch('live_documents.reader_query', side_effect=save_after_read):
            initial = reader.catalog(self.project)
        self.assertNotIn('新增.md', initial['files'])
        self.assertIn('新增.md', reader.catalog(self.project, refresh=True)['files'])

    def test_engineering_pages_use_original_markdown_and_current_heading_metadata(self):
        source = self.root / 'engineering'
        (source / 'content').mkdir(parents=True)
        (source / 'content/home.md').write_text('# 工程首页\n\n旧正文', encoding='utf-8')
        config = {'schemaVersion': 1, 'project': {'id': 'engineering', 'title': '工程'}, 'home': 'content/home.md',
                  'sections': [], 'documents': {}, 'publish': {'sources': [], 'assets': []}}
        (source / 'docpro.config.json').write_text(json.dumps(config), encoding='utf-8')
        project = {**self.project, 'id': 'engineering', 'source': str(source), 'mode': None}
        reader = LiveDocuments(self.cache, self.helper)
        self.assertEqual(reader.catalog(project)['payload']['pages'][0]['title'], '工程首页')
        (source / 'content/home.md').write_text('# 更新标题\n\n## 新章节\n\n新正文', encoding='utf-8')
        payload = reader.catalog(project, refresh=True)['payload']
        self.assertEqual(payload['pages'][0]['title'], '更新标题')
        self.assertIn('新章节', str(payload['pages'][0]['presentation']))
        self.assertEqual(reader.document(project, 'content/home.md').encode(), (source / 'content/home.md').read_bytes())
        with patch('live_documents.reader_query', wraps=reader_query) as query:
            reader.catalog(project, refresh=True)
            self.assertEqual(query.call_count, 0)
            config['project']['title'] = '配置更新后的名称'
            (source / 'docpro.config.json').write_text(json.dumps(config), encoding='utf-8')
            self.assertEqual(reader.catalog(project, refresh=True)['payload']['config']['project']['title'], '配置更新后的名称')
            self.assertEqual(query.call_count, 1)


if __name__ == '__main__':
    unittest.main()
