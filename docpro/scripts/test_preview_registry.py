"""Registry behavior and cross-process writes, isolated under the skill workspace."""
import json
import multiprocessing
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.parse import quote

sys.dont_write_bytecode = True
from preview_registry import Registry


def route(doc='content/首页.md', anchor=''):
    return '#/' + quote(doc, safe='') + ('/' + quote(anchor, safe='') if anchor else '')


def write_positions(filename, projects, project_id, barrier):
    registry = Registry(Path(filename))
    barrier.wait()
    for number in range(20):
        registry.update_focus(project_id, route(anchor=str(number)), projects)


class RegistryTests(unittest.TestCase):
    def setUp(self):
        work = Path(__file__).resolve().parent.parent / '.work'
        work.mkdir(exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix='registry-test-', dir=work))
        self.path = self.root / '.docpro/register.json'
        self.registry = Registry(self.path)
        self.projects = [self.project('template-' + kind, kind) for kind in ['software', 'operations', 'research', 'general']]

    def tearDown(self):
        shutil.rmtree(self.root)

    def project(self, identifier, kind, template=True):
        return {'id': identifier, 'type': kind, 'source': str(self.root / identifier), 'template': template,
                'title': '测试项目 ' + identifier, 'home': 'content/首页.md', 'pages': ['content/首页.md', 'content/说明.md']}

    def load(self):
        return json.loads(self.path.read_text(encoding='utf-8'))

    def save(self, value):
        self.path.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')

    def test_first_registration_and_leaf_to_group_preserve_focus(self):
        self.registry.sync(self.projects)
        original = self.load()
        self.assertEqual([n['id'] for n in original['nodes']], ['01', '02', '03', '04'])
        self.assertTrue(all(not n['child'] for n in original['nodes']))
        self.registry.update_focus('template-software', route('content/说明.md', '介绍'), self.projects)
        projects = self.projects + [self.project('example-software-demo', 'software', False)]
        self.registry.sync(projects)
        software = self.load()['nodes'][0]
        self.assertNotIn('path', software)
        self.assertEqual(len(software['child']), 2)
        self.assertEqual(software['child'][0]['name'], '软件工程模板')
        self.assertEqual(software['child'][0]['focus'], route('content/说明.md', '介绍'))
        self.assertEqual(self.registry.landing(projects), '/p/template-software/' + route('content/说明.md', '介绍'))

    def test_first_registration_with_case(self):
        projects = self.projects + [self.project('example-software-demo', 'software', False)]
        self.registry.sync(projects)
        software = self.load()['nodes'][0]
        self.assertEqual([n['id'] for n in software['child']], ['01', '02'])
        self.assertNotIn('path', software)

    def test_user_labels_order_and_missing_project_are_preserved(self):
        projects = self.projects + [self.project('example-software-demo', 'software', False)]
        self.registry.sync(projects)
        value = self.load()
        value['nodes'][0]['name'] = '我的工程'
        value['nodes'][0]['desc'] = '自定义说明'
        value['nodes'][0]['id'] = '09'
        value['lastProject'] = projects[-1]['source']
        self.save(value)
        self.registry.sync(self.projects)
        view = self.registry.view(self.projects)
        software = view['nodes'][-1]
        self.assertEqual((software['name'], software['desc'], software['id']), ('我的工程', '自定义说明', '09'))
        missing = software['child'][-1]
        self.assertFalse(missing['available'])
        self.assertIsNone(missing['url'])
        self.assertEqual(self.registry.landing(self.projects), '/p/template-software/' + route())

    def test_unknown_document_falls_back_and_invalid_route_is_rejected(self):
        self.registry.sync(self.projects)
        self.registry.update_focus('template-software', route('content/deleted.md', 'old'), self.projects)
        self.assertEqual(self.load()['nodes'][0]['focus'], route())
        before = self.path.read_bytes()
        for invalid in ['https://example.com', '#/a/b/c', '#/%zz', '#/%00', '#/']:
            with self.subTest(focus=invalid), self.assertRaises(ValueError):
                self.registry.update_focus('template-software', invalid, self.projects)
        self.assertEqual(before, self.path.read_bytes())

    def test_rebuild_reconciles_removed_document(self):
        self.registry.sync(self.projects)
        self.registry.update_focus('template-software', route('content/说明.md'), self.projects)
        self.projects[0]['pages'] = ['content/首页.md']
        self.registry.sync(self.projects)
        self.assertEqual(self.load()['nodes'][0]['focus'], route())

    def test_corrupt_and_invalid_files_are_not_overwritten(self):
        self.registry.sync(self.projects)
        valid = self.load()
        invalid = json.loads(json.dumps(valid))
        invalid['nodes'][1]['id'] = '01'
        for data in ['{broken', json.dumps(invalid)]:
            self.path.write_text(data, encoding='utf-8')
            with self.assertRaises(ValueError):
                self.registry.sync(self.projects)
            self.assertEqual(self.path.read_text(encoding='utf-8'), data)
        for mutate in [lambda v: v['nodes'][1].update(path=v['nodes'][0]['path']),
                       lambda v: v['nodes'][0].update(child=[v['nodes'][1]]),
                       lambda v: v['nodes'][0].update(path='../relative')]:
            value = json.loads(json.dumps(valid))
            mutate(value)
            self.save(value)
            before = self.path.read_bytes()
            with self.assertRaises(ValueError):
                self.registry.view(self.projects)
            self.assertEqual(self.path.read_bytes(), before)

    def test_external_edit_conflict_preserves_external_content(self):
        self.registry.sync(self.projects)
        external = self.load()
        external['nodes'][0]['desc'] = '编辑器刚刚修改'
        with patch('preview_registry.os.fsync', side_effect=lambda _: self.save(external)):
            with self.assertRaisesRegex(ValueError, '外部修改'):
                self.registry.update_focus('template-software', route(anchor='new'), self.projects)
        self.assertEqual(self.load(), external)
        self.assertEqual(list(self.path.parent.glob('.register-*.json')), [])

    def test_failed_atomic_replace_preserves_original_and_cleans_temporary(self):
        self.registry.sync(self.projects)
        before = self.path.read_bytes()
        with patch('preview_registry.os.replace', side_effect=OSError('simulated commit failure')):
            with self.assertRaisesRegex(OSError, 'commit failure'):
                self.registry.update_focus('template-software', route(anchor='new'), self.projects)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.path.parent.glob('.register-*.json')), [])

    def test_process_writers_do_not_lose_each_others_updates(self):
        self.registry.sync(self.projects)
        context = multiprocessing.get_context('spawn')
        barrier = context.Barrier(2)
        workers = [context.Process(target=write_positions, args=(str(self.path), self.projects, identifier, barrier))
                   for identifier in ['template-software', 'template-research']]
        for worker in workers:
            worker.start()
        for worker in workers:
            worker.join(15)
            if worker.is_alive():
                worker.terminate()
                worker.join()
                self.fail('registry writer did not finish')
            self.assertEqual(worker.exitcode, 0)
        nodes = self.load()['nodes']
        self.assertEqual(nodes[0]['focus'], route(anchor='19'))
        self.assertEqual(nodes[2]['focus'], route(anchor='19'))

    def test_read_does_not_create_registry_and_persisted_shape_has_no_runtime_fields(self):
        with self.assertRaises(ValueError):
            self.registry.view(self.projects)
        self.assertFalse(self.path.exists())
        self.registry.sync(self.projects)
        before = self.path.read_bytes()
        self.assertTrue(self.registry.view(self.projects)['nodes'][0]['available'])
        self.assertEqual(before, self.path.read_bytes())
        self.assertNotIn('url', self.load()['nodes'][0])

    def test_navigation_url_is_stable_but_landing_uses_latest_focus(self):
        self.registry.sync(self.projects)
        before = self.registry.view(self.projects)['nodes'][0]
        self.assertEqual(before['url'], '/open/template-software')
        self.registry.update_focus('template-software', route('content/说明.md', '最新位置'), self.projects)
        after = self.registry.view(self.projects)['nodes'][0]
        self.assertEqual(after['url'], before['url'])
        self.assertNotEqual(after['focus'], before['focus'])
        self.assertEqual(self.registry.landing(self.projects), '/p/template-software/' + after['focus'])

    def test_reset_all_focus_preserves_metadata_and_uses_each_actual_home(self):
        self.projects[2]['home'] = 'content/科研起点.md'
        self.projects[2]['pages'].append(self.projects[2]['home'])
        self.registry.sync(self.projects)
        for project in self.projects:
            self.registry.update_focus(project['id'], route('content/说明.md', '旧章节'), self.projects)
        before = self.load()
        before['nodes'][0].update(name='我的工程', desc='保留说明', id='09')
        self.save(before)
        response = self.registry.reset_focus('template-research', self.projects)
        expected = json.loads(json.dumps(before))
        for node, project in zip(expected['nodes'], self.projects):
            node['focus'] = route(project['home'])
        expected['lastProject'] = self.projects[2]['source']
        self.assertEqual(self.load(), expected)
        self.assertEqual(response, {'ok': True, 'url': '/p/template-research/' + route('content/科研起点.md')})

    def test_reset_keeps_missing_project_unrecorded_until_its_home_is_known(self):
        self.registry.sync(self.projects)
        self.registry.update_focus('template-operations', route('content/说明.md'), self.projects)
        available = [project for project in self.projects if project['type'] != 'operations']
        self.registry.reset_focus('template-software', available)
        self.assertEqual(self.load()['nodes'][1]['focus'], '')
        missing = self.registry.view(available)['nodes'][1]
        self.assertFalse(missing['available'])
        self.assertEqual(missing['path'], self.projects[1]['source'])
        self.assertIsNone(missing['url'])
        self.projects[1]['home'] = 'content/运维新首页.md'
        self.projects[1]['pages'].append(self.projects[1]['home'])
        before = self.path.read_bytes()
        restored = self.registry.view(self.projects)['nodes'][1]
        self.assertEqual(restored['focus'], route('content/运维新首页.md'))
        self.assertEqual(before, self.path.read_bytes())
        self.registry.sync(self.projects)
        self.assertEqual(self.load()['nodes'][1]['focus'], route('content/运维新首页.md'))

    def test_reset_reaches_nested_template_and_case_without_changing_group(self):
        case = self.project('example-software-demo', 'software', False)
        projects = self.projects + [case]
        self.registry.sync(projects)
        for project in projects:
            self.registry.update_focus(project['id'], route('content/说明.md', '旧位置'), projects)
        before = self.load()['nodes'][0]
        self.registry.reset_focus(case['id'], projects)
        after = self.load()['nodes'][0]
        expected = json.loads(json.dumps(before))
        for child in expected['child']:
            child['focus'] = route()
        self.assertEqual(after, expected)
        self.assertEqual(self.registry.landing(projects), '/p/example-software-demo/' + route())

    def test_reset_rejects_unknown_or_unregistered_current_without_writing(self):
        self.registry.sync(self.projects)
        before = self.path.read_bytes()
        with self.assertRaises(ValueError):
            self.registry.reset_focus('unknown', self.projects)
        self.assertEqual(before, self.path.read_bytes())
        value = self.load()
        value['nodes'] = value['nodes'][1:]
        self.save(value)
        before = self.path.read_bytes()
        with self.assertRaises(ValueError):
            self.registry.reset_focus('template-software', self.projects)
        self.assertEqual(before, self.path.read_bytes())

    def test_reset_commit_failure_leaves_all_previous_focus_untouched(self):
        self.registry.sync(self.projects)
        self.registry.update_focus('template-software', route('content/说明.md'), self.projects)
        before = self.path.read_bytes()
        with patch('preview_registry.os.replace', side_effect=OSError('simulated commit failure')):
            with self.assertRaises(OSError):
                self.registry.reset_focus('template-research', self.projects)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.path.parent.glob('.register-*.json')), [])

    def test_reset_and_new_navigation_are_serialized_without_restoring_other_old_focus(self):
        self.registry.sync(self.projects)
        for project in self.projects:
            self.registry.update_focus(project['id'], route('content/说明.md'), self.projects)
        writing, release, navigation_started, navigation_done = [threading.Event() for _ in range(4)]
        errors = []
        commit = self.registry._write

        def blocked_commit(value, before):
            writing.set()
            if not release.wait(3):
                raise RuntimeError('test release timed out')
            commit(value, before)

        def reset():
            try:
                self.registry.reset_focus('template-research', self.projects)
            except Exception as error:
                errors.append(error)

        def navigate():
            navigation_started.set()
            try:
                Registry(self.path).update_focus('template-software', route(anchor='新导航'), self.projects)
            except Exception as error:
                errors.append(error)
            finally:
                navigation_done.set()

        reset_thread, navigate_thread = threading.Thread(target=reset), threading.Thread(target=navigate)
        with patch.object(self.registry, '_write', side_effect=blocked_commit):
            reset_thread.start()
            try:
                self.assertTrue(writing.wait(2))
                navigate_thread.start()
                self.assertTrue(navigation_started.wait(2))
                self.assertFalse(navigation_done.wait(.05))
            finally:
                release.set()
                reset_thread.join(3)
                if navigate_thread.ident is not None:
                    navigate_thread.join(3)
        self.assertFalse(reset_thread.is_alive())
        self.assertFalse(navigate_thread.is_alive())
        self.assertEqual(errors, [])
        value = self.load()
        self.assertEqual(value['nodes'][0]['focus'], route(anchor='新导航'))
        self.assertTrue(all(node['focus'] == route() for node in value['nodes'][1:]))

    def test_real_project_registration_supports_empty_list_and_root_leaves(self):
        self.registry.sync_projects([])
        self.assertEqual(self.load(), {'schemaVersion': 1, 'nodes': [], 'lastProject': None})
        projects = [{**project, 'template': False} for project in self.projects]
        self.registry.sync_projects(projects)
        nodes = self.load()['nodes']
        self.assertEqual([n['name'] for n in nodes], [p['title'] for p in projects])
        self.assertTrue(all(not n['child'] for n in nodes))
        self.assertEqual([n['path'] for n in nodes], [p['source'] for p in projects])

    def test_real_project_sync_preserves_manual_tree_labels_order_focus_and_missing_nodes(self):
        projects = [{**project, 'template': False} for project in self.projects[:2]]
        self.registry.sync_projects(projects)
        self.registry.update_focus(projects[0]['id'], route('content/说明.md', '保留位置'), projects)
        value = self.load()
        value['nodes'][0].update(id='07', name='手工名称', desc='手工说明')
        group = {'id': '45', 'name': '我的分类', 'desc': '不替换分类', 'child': value['nodes']}
        value['nodes'] = [group]
        self.save(value)
        previous = self.load()
        addition = {**self.projects[2], 'template': False}
        self.registry.sync_projects([{**projects[0], 'title': '更名不覆盖人工名字'}, addition])
        current = self.load()
        self.assertEqual(current['nodes'][0], previous['nodes'][0])
        self.assertEqual(current['lastProject'], previous['lastProject'])
        self.assertEqual(current['nodes'][1]['name'], addition['title'])
        self.assertEqual(current['nodes'][1]['id'], '01')
        group_view = self.registry.view([projects[0], addition])['nodes'][1]
        missing = next(node for node in group_view['child'] if node['path'] == projects[1]['source'])
        self.assertFalse(missing['available'])
        self.registry.sync_projects([])
        self.assertEqual(self.load(), current)

    def test_real_project_sync_rejects_duplicate_paths_ids_and_corruption_without_writing(self):
        self.registry.sync_projects(self.projects[:1])
        before = self.path.read_bytes()
        for duplicate in [{**self.projects[1], 'source': self.projects[0]['source']},
                          {**self.projects[1], 'id': self.projects[0]['id']}]:
            with self.assertRaises(ValueError):
                self.registry.sync_projects([self.projects[0], duplicate])
            self.assertEqual(self.path.read_bytes(), before)
        self.path.write_text('{broken')
        with self.assertRaises(ValueError):
            self.registry.sync_projects([])
        self.assertEqual(self.path.read_text(encoding='utf-8'), '{broken')

    def test_view_exposes_actual_reading_id_with_preview_compatibility_fallback(self):
        self.projects[1]['readingId'] = 'real-project-reading-state'
        self.registry.sync_projects(self.projects)
        nodes = self.registry.view(self.projects)['nodes']
        self.assertEqual(nodes[0]['readingId'], 'docpro-preview-template-software')
        self.assertEqual(nodes[1]['readingId'], 'real-project-reading-state')
        self.assertNotIn('readingId', self.load()['nodes'][1])


if __name__ == '__main__':
    unittest.main()
