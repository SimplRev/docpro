import json
from pathlib import Path
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

from preview_registry import Registry
from document_labels import ALL, EMPTY


class LabelTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.registry = Registry(Path(tmp.name) / 'register.json')
        self.doc, self.other = 'content/a/n.md', 'content/b/n.md'
        self.projects = [dict(id=name, type='general', title=name, source=str(Path(tmp.name) / name),
                              home=self.doc, pages=[self.doc, self.other], live=True) for name in ['a', 'b']]
        self.registry.sync_projects(self.projects)
        self.model = {'config': {'documents': {}}, 'pages': [{'id': d} for d in self.projects[0]['pages']]}
        self.read = {**EMPTY, 'read': True, 'rev': '1' * 32}

    def labels(self, project=0, **request):
        return self.registry.labels(self.projects[project], self.model, request)

    def mark(self, doc, rev='', **values):
        return self.labels(document=doc, mark={'expect': rev, 'next': {**self.read, **values}})

    def test_locked_independent_changes_and_reset(self):
        with ThreadPoolExecutor(3) as workers:
            jobs = [workers.submit(self.mark, d) for d in [self.doc, self.other]]
            jobs.append(workers.submit(self.registry.update_focus, 'b', '#/content%2Fb%2Fn.md', self.projects))
            for job in jobs:
                job.result()
        before = self.registry.view(self.projects)
        self.assertNotIn('documentLabels', json.dumps(before))
        self.assertEqual(before['nodes'][1]['focus'], '#/content%2Fb%2Fn.md')
        self.assertEqual(self.labels(1), {'marks': {}, 'filter': ALL})
        self.assertEqual(len(self.labels()['marks']), 2)
        self.labels(filter={'expect': '', 'next': {'name': 'read', 'rev': '2' * 32}})
        self.labels(reset=self.doc, expect=self.read['rev'])
        result = self.labels()
        self.assertEqual(result['marks'][self.other], self.read)
        self.assertEqual(result['filter']['name'], 'read')
        self.assertFalse(result['marks'][self.doc]['read'])
        with self.assertRaises(ValueError):
            self.mark(self.doc, self.read['rev'])
        self.labels(reset=self.other, expect=self.read['rev'])
        self.assertEqual(self.labels()['filter']['name'], 'all')
        self.assertEqual(before, self.registry.view(self.projects))
        self.registry.reset_focus('a', self.projects)
        self.assertEqual(self.labels()['marks'][self.doc], result['marks'][self.doc])

    def test_alias_and_unique_stable_identity(self):
        self.mark(self.doc)
        self.model['aliases'] = {self.doc: self.other}
        self.assertNotIn(self.other, self.labels()['marks'])
        self.model['pages'].pop(0)
        self.assertEqual(self.labels()['marks'][self.other], self.read)
        self.model['aliases'] = {self.doc: 'mid', 'mid': self.other}
        self.assertNotIn(self.other, self.labels()['marks'])
        self.model['config']['documents'] = {self.other: {'id': 'stable'}}
        self.mark(self.other, color='blue')
        self.model['config']['documents'][self.doc] = {'id': 'stable'}
        self.model['pages'] = [{'id': self.doc}]
        self.assertEqual(self.labels()['marks'][self.doc]['color'], 'blue')
        self.model['pages'].append({'id': self.other})
        with self.assertRaises(ValueError):
            self.labels()

    def test_generated_preview_tracks_file_not_synthetic_route(self):
        node = dict(kind='document', id='notes/example.pdf', pageId='first', children=[])
        self.model['config'] = dict(mode='documents', tree=[node])
        self.mark('first')
        node['pageId'] = 'second'
        self.assertEqual(self.labels(inspect='second')['mark'], self.read)
        node['id'] = 'archive/example.pdf'
        self.assertEqual(self.labels(inspect='second')['mark'], EMPTY)

    def test_malformed_stale_or_partial_changes_never_write(self):
        before = self.registry.path.read_bytes()
        for request in [dict(inspect='../outside'), dict(reset=self.doc), dict(reset=self.doc, expect='old'),
                        dict(document=self.doc, mark={'expect': '', 'next': {**self.read, 'color': 'pink'}}),
                        dict(document=self.doc, mark={'expect': '', 'next': self.read},
                             filter={'expect': 'stale', 'next': {'name': 'read', 'rev': 'a' * 32}}),
                        dict(filter={'expect': '', 'next': {'name': 'bad', 'rev': 'a' * 32}}),
                        dict(marks={}), dict(inspect=self.doc, extra=True)]:
            with self.assertRaises(ValueError):
                self.labels(**request)
            self.assertEqual(before, self.registry.path.read_bytes())

    def test_empty_reset_is_a_read_and_stale_version_still_fails(self):
        for marked in (False, True):
            if marked:
                self.mark(self.doc)
                self.labels(reset=self.doc, expect=self.read['rev'])
            item = self.labels(inspect=self.doc)
            before = self.registry.path.stat()
            self.assertEqual(self.labels(reset=self.doc, expect=item['mark']['rev']), item)
            self.assertEqual(self.registry.path.stat().st_ino, before.st_ino)
            with self.assertRaises(ValueError):
                self.labels(reset=self.doc, expect='3' * 32)

    def test_reader_reset_is_one_checked_mark_and_optional_filter_change(self):
        self.mark(self.doc, star=True, color='green')
        selected = {'name': 'green', 'rev': '2' * 32}
        state = self.labels(filter={'expect': '', 'next': selected})
        clear = {'document': self.doc, 'resetFilter': selected['rev'],
                 'mark': {'expect': self.read['rev'], 'next': {**EMPTY, 'rev': '3' * 32}}}
        fallback = {'expect': selected['rev'], 'next': {**ALL, 'rev': '4' * 32}}
        for patch in [clear, {**clear, 'resetFilter': ''}, {**clear, 'filter': {**fallback, 'expect': ''}}]:
            with self.assertRaises(ValueError):
                self.labels(**patch)
            self.assertEqual(self.labels(), state)
        cleared = self.labels(**clear, filter=fallback)
        self.assertEqual(cleared, {'marks': {self.doc: clear['mark']['next']}, 'filter': fallback['next']})
        restored = self.labels(document=self.doc, mark={'expect': '3' * 32, 'next': state['marks'][self.doc]},
                               filter={'expect': '4' * 32, 'next': selected})
        self.assertEqual(restored, state)
        self.mark(self.other, color='green')
        with self.assertRaises(ValueError):
            self.labels(**clear, filter=fallback)
        self.assertEqual(self.labels()['marks'][self.doc], state['marks'][self.doc])
        result = self.labels(**clear)
        self.assertEqual(result['filter'], selected)
        self.assertTrue(result['marks'][self.other]['read'])
        with self.assertRaises(ValueError):
            self.labels(**clear)
