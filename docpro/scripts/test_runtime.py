"""Exercise the global runtime in an isolated root; no npm, browser or daemon."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
import runtime
import docpro
from preview_registry import _url


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        work = runtime.SKILL / '.work'
        work.mkdir(exist_ok=True)
        self.workspace = Path(tempfile.mkdtemp(prefix='runtime-test-', dir=work))
        self.root = self.workspace / 'global'
        self.reader_hash = 'a' * 64
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.addCleanup(shutil.rmtree, self.workspace)
        self.stack.enter_context(redirect_stdout(StringIO()))
        self.deps = self.stack.enter_context(patch.object(runtime, 'dependencies', return_value=self.workspace / 'modules'))
        self.builder = self.stack.enter_context(patch.object(runtime, 'build_reader', side_effect=self.build_reader))
        self.runner = self.stack.enter_context(patch.object(runtime.LiveDocuments, 'descriptor', side_effect=self.read_metadata))
        self.starter = self.stack.enter_context(patch.object(runtime, 'start_service', return_value={'url': 'http://127.0.0.1:39871/'}))

    def build_reader(self, root, modules):
        shared = root / 'shared' / self.reader_hash
        shared.mkdir(parents=True, exist_ok=True)
        (shared / 'index.html').write_text('<html><head></head></html>')
        reader = root / 'work/shared-reader'
        reader.mkdir(parents=True, exist_ok=True)
        return self.reader_hash, reader, shared

    def read_metadata(self, project, refresh=False):
        source = Path(project['source'])
        config = ({'home': 'generated/home.md', 'publish': {'assets': []}}
                  if project.get('mode') == 'documents' else json.loads((source / 'docpro.config.json').read_text(encoding='utf-8')))
        for name in config['publish']['assets']:
            runtime.safe_child(source, name)
        return {**project, 'home': config['home'], 'pages': [config['home'], 'content/second.md']}

    def project(self, name='one', identifier=None):
        target = self.workspace / name
        (target / 'content').mkdir(parents=True)
        (target / 'content/home.md').write_text('# 首页\n', encoding='utf-8')
        (target / 'content/second.md').write_text('# 第二页\n', encoding='utf-8')
        (target / 'sources').mkdir()
        (target / '.docpro').mkdir()
        (target / '.docpro/private.md').write_text('private-not-for-browser')
        config = {'project': {'id': identifier or 'docpro-' + name, 'title': name},
                  'home': 'content/home.md', 'publish': {'sources': [], 'assets': []}}
        (target / 'docpro.config.json').write_text(json.dumps(config), encoding='utf-8')
        return target

    def read_manifest(self):
        return json.loads((self.root / 'projects.json').read_text(encoding='utf-8'))

    def read_registry(self):
        return json.loads((self.root / 'register.json').read_text(encoding='utf-8'))

    def test_empty_setup_installs_reader_service_and_separate_registry(self):
        result = runtime.ensure_runtime(self.root, start=False)
        self.assertEqual(result['projects'], 0)
        self.assertNotIn('url', result)
        self.assertEqual(self.read_registry(), {'schemaVersion': 1, 'nodes': [], 'lastProject': None})
        self.assertEqual(self.read_manifest()['projects'], [])
        self.assertTrue((self.root / 'shared' / self.reader_hash / 'index.html').is_file())
        for name in runtime.SERVICE_FILES:
            self.assertEqual((self.root / 'service' / name).read_bytes(), (runtime.SKILL / 'scripts' / name).read_bytes())
        self.assertFalse((self.root / '.docpro').exists())
        self.starter.assert_not_called()

    def test_repeated_use_reads_metadata_without_content_packages_and_keeps_identity(self):
        project = self.project()
        first = runtime.ensure_runtime(self.root, project, 'software')
        before = (self.root / 'register.json').read_bytes()
        runtime.ensure_runtime(self.root, project)
        self.assertEqual(first['url'], 'http://127.0.0.1:39871/open/docpro-one')
        self.assertEqual(self.runner.call_count, 2)
        self.assertEqual((self.root / 'register.json').read_bytes(), before)
        item = self.read_manifest()['projects'][0]
        self.assertEqual(item['id'], 'docpro-one')
        self.assertEqual(item['readingId'], 'docpro-one')
        self.assertEqual(item['type'], 'software')
        self.assertEqual(item['source'], str(project))
        self.assertTrue(item['live'])
        self.assertNotIn('dataDir', item)
        self.assertEqual(list((self.root / 'projects').iterdir()), [])

    def test_only_real_macos_runtime_uses_autostart(self):
        with patch.object(runtime.shutil, 'which', return_value='node'), \
                patch.object(runtime, 'start_autostart', return_value={'url': 'http://127.0.0.1:9393/'}) as auto:
            with patch.object(runtime.sys, 'platform', 'darwin'):
                isolated = runtime.ensure_runtime(self.root)
                auto.assert_not_called()
                self.starter.assert_called_with(self.root, port=0)
                self.assertIn('not-configured', isolated['autostart'])
                with patch.object(runtime, 'runtime_root', return_value=self.root):
                    enabled = runtime.ensure_runtime()
                    auto.assert_called_once_with(self.root)
                    self.assertIn('enabled', enabled['autostart'])
            auto.reset_mock()
            with patch.object(runtime.sys, 'platform', 'linux'), patch.object(runtime, 'runtime_root', return_value=self.root):
                unsupported = runtime.ensure_runtime()
                auto.assert_not_called()
                self.starter.assert_called_with(self.root, port=9393)
                self.assertIn('not-configured', unsupported['autostart'])

    def test_setup_never_installs_autostart(self):
        with patch.object(runtime, 'start_autostart') as auto, patch.object(runtime, 'runtime_root', return_value=self.root):
            runtime.ensure_runtime(start=False)
            auto.assert_not_called()

    def test_cli_stop_and_disable_are_scoped_to_the_real_runtime(self):
        with patch.object(runtime, 'runtime_root', return_value=self.root), patch.object(runtime.sys, 'platform', 'darwin'), \
                patch.object(runtime, 'stop_autostart') as auto, patch.object(runtime, 'stop_service') as stop:
            for action, remove in [('stop', False), ('disable-autostart', True)]:
                with patch.object(sys, 'argv', ['runtime.py', action]):
                    self.assertEqual(runtime.main(), 0)
                    auto.assert_called_with(self.root, remove=remove)
            auto.reset_mock()
            isolated = self.workspace / 'other'
            with patch.object(sys, 'argv', ['runtime.py', 'stop', '--root', str(isolated)]):
                self.assertEqual(runtime.main(), 0)
                auto.assert_not_called()
                stop.assert_called_once_with(isolated)

    def test_two_projects_keep_prior_contents_and_register_once(self):
        one, two = self.project('one'), self.project('two')
        runtime.ensure_runtime(self.root, one, start=False)
        first = self.read_manifest()['projects'][0]
        runtime.ensure_runtime(self.root, two, start=False)
        items = {p['id']: p for p in self.read_manifest()['projects']}
        self.assertEqual(set(items), {'docpro-one', 'docpro-two'})
        self.assertEqual(items['docpro-one'], first)
        self.assertEqual({n['path'] for n in self.read_registry()['nodes']}, {str(one), str(two)})
        self.assertEqual(self.runner.call_count, 2)

    def test_plain_registration_is_read_only_and_refresh_keeps_mode_alias_and_identity(self):
        source = self.workspace / '纯文档'
        source.mkdir()
        (source / '笔记.md').write_text('原样正文', encoding='utf-8')
        before = {p: p.read_bytes() for p in source.rglob('*') if p.is_file()}
        runtime.ensure_runtime(self.root, source, documents=True, alias='别名', start=False)
        item = self.read_manifest()['projects'][0]
        self.assertEqual(item['mode'], 'documents')
        self.assertEqual(item['title'], '别名')
        self.assertEqual(self.runner.call_args.args[0]['mode'], 'documents')
        runtime.ensure_runtime(self.root, source, start=False)
        self.assertEqual(self.runner.call_count, 2)
        self.assertEqual(self.read_manifest()['projects'][0]['id'], item['id'])
        self.assertEqual(self.read_registry()['nodes'][0]['name'], '别名')
        (source / '空文件夹').mkdir()
        runtime.ensure_runtime(self.root, source, start=False)
        self.assertEqual(self.runner.call_count, 3)
        runtime.ensure_runtime(self.root, source, documents=True, alias='新名', start=False)
        self.assertEqual(self.read_registry()['nodes'][0]['name'], '新名')
        self.assertEqual({p: p.read_bytes() for p in source.rglob('*') if p.is_file()}, before)

    def test_plain_registration_does_not_convert_an_existing_engineering_project(self):
        project = self.project()
        runtime.ensure_runtime(self.root, project, start=False)
        with self.assertRaisesRegex(ValueError, '工程模式'):
            runtime.ensure_runtime(self.root, project, documents=True, start=False)

    def test_plain_ignore_is_stored_in_registry_and_controls_refresh(self):
        source = self.workspace / 'notes'
        (source / 'knowledge').mkdir(parents=True)
        (source / 'knowledge/a.md').write_text('old')
        (source / 'keep.md').write_text('keep')
        runtime.ensure_runtime(self.root, source, documents=True, ignore=['knowledge'], start=False)
        self.assertEqual(self.read_registry()['nodes'][0]['ignore'], ['knowledge'])
        (source / 'knowledge/a.md').write_text('changed')
        runtime.ensure_runtime(self.root, source, start=False)
        self.assertEqual(self.runner.call_args.args[0]['ignore'], ['knowledge'])
        registry = self.read_registry()
        registry['nodes'][0]['ignore'] = ['keep.md']
        (self.root / 'register.json').write_text(json.dumps(registry), encoding='utf-8')
        runtime.ensure_runtime(self.root, source, start=False)
        self.assertEqual(self.runner.call_count, 3)
        self.assertEqual(self.read_manifest()['projects'][0]['ignore'], ['keep.md'])
        runtime.ensure_runtime(self.root, source, ignore=[], start=False)
        self.assertEqual(self.read_registry()['nodes'][0]['ignore'], [])
        self.assertEqual(self.runner.call_count, 4)

    def test_plain_ignore_invalid_values_are_rejected(self):
        source = self.workspace / 'notes'
        source.mkdir()
        for ignore in ['knowledge', ['../escape'], ['/absolute'], [''], ['C:/absolute'], ['a\\b']]:
            with self.subTest(ignore=ignore), self.assertRaisesRegex(ValueError, 'ignore'):
                runtime.ensure_runtime(self.root, source, documents=True, ignore=ignore, start=False)
        self.runner.assert_not_called()

    def test_rebuild_preserves_user_tree_names_and_focus(self):
        project = self.project()
        runtime.ensure_runtime(self.root, project, start=False)
        registry = self.read_registry()
        leaf = registry['nodes'][0]
        leaf.update(name='手动名称', desc='保留说明', focus=_url('content/second.md', '当前节'), id='07')
        registry['nodes'] = [{'id': '04', 'name': '我的分组', 'desc': '自定义', 'child': [leaf]}]
        registry['lastProject'] = str(project)
        (self.root / 'register.json').write_text(json.dumps(registry), encoding='utf-8')
        (project / 'content/second.md').write_text('# 第二页\n更新\n', encoding='utf-8')
        runtime.ensure_runtime(self.root, project, start=False)
        self.assertEqual(self.read_registry(), registry)
        self.assertEqual(self.runner.call_count, 2)

    def test_same_id_different_path_is_rejected_before_build(self):
        one = self.project('one')
        runtime.ensure_runtime(self.root, one, start=False)
        before = (self.root / 'projects.json').read_bytes()
        clone = self.project('clone', 'docpro-one')
        with self.assertRaisesRegex(ValueError, '已用于其他路径'):
            runtime.ensure_runtime(self.root, clone, start=False)
        self.assertEqual(self.runner.call_count, 1)
        self.assertEqual((self.root / 'projects.json').read_bytes(), before)

    def test_same_path_changed_id_is_rejected(self):
        project = self.project()
        runtime.ensure_runtime(self.root, project, start=False)
        config = json.loads((project / 'docpro.config.json').read_text(encoding='utf-8'))
        config['project']['id'] = 'docpro-renamed'
        (project / 'docpro.config.json').write_text(json.dumps(config), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '身份'):
            runtime.ensure_runtime(self.root, project, start=False)
        self.assertEqual(self.runner.call_count, 1)
        self.assertEqual(self.read_manifest()['projects'][0]['id'], 'docpro-one')

    def test_failed_metadata_read_preserves_manifest_and_registry(self):
        project = self.project()
        runtime.ensure_runtime(self.root, project, start=False)
        before = {name: (self.root / name).read_bytes() for name in ['projects.json', 'register.json']}
        (project / 'content/home.md').write_text('# 新版本\n', encoding='utf-8')
        self.runner.side_effect = RuntimeError('metadata failed')
        with self.assertRaisesRegex(RuntimeError, 'metadata failed'):
            runtime.ensure_runtime(self.root, project)
        self.assertEqual({name: (self.root / name).read_bytes() for name in before}, before)
        self.assertEqual(list((self.root / 'projects').iterdir()), [])
        self.starter.assert_not_called()

    def test_unknown_root_and_corrupt_registry_are_preserved(self):
        self.root.mkdir()
        user_file = self.root / 'notes.md'
        user_file.write_text('用户原件', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '非受管'):
            runtime.ensure_runtime(self.root, start=False)
        self.assertEqual(user_file.read_text(encoding='utf-8'), '用户原件')
        user_file.unlink()
        runtime.ensure_runtime(self.root, start=False)
        (self.root / 'register.json').write_text('{broken')
        count = self.builder.call_count
        with self.assertRaises(ValueError):
            runtime.ensure_runtime(self.root, start=False)
        self.assertEqual(self.builder.call_count, count)
        self.assertEqual((self.root / 'register.json').read_text(encoding='utf-8'), '{broken')

    def test_symlink_runtime_and_managed_children_are_rejected(self):
        actual = self.workspace / 'actual'
        actual.mkdir()
        def link(path):
            if sys.platform == 'win32':
                import _winapi
                _winapi.CreateJunction(str(actual), str(path))
            else:
                path.symlink_to(actual, target_is_directory=True)
        link(self.root)
        with self.assertRaisesRegex(ValueError, '符号链接'):
            runtime.ensure_runtime(self.root, start=False)
        self.root.rmdir() if sys.platform == 'win32' else self.root.unlink()
        runtime.prepare_root(self.root)
        (self.root / 'projects').rmdir()
        link(self.root / 'projects')
        with self.assertRaisesRegex(ValueError, '符号链接'):
            runtime.ensure_runtime(self.root, start=False)
        self.assertEqual(list(actual.iterdir()), [])

    def test_global_root_and_stale_live_focus(self):
        hub = self.project('.docpro', 'global-test')
        with patch.object(Path, 'home', return_value=self.workspace):
            self.assertEqual(docpro.initialization_paths(hub), (hub, hub))
            root = hub / '.docpro/runtime'
            self.assertEqual(runtime.runtime_root(), root)
            runtime.ensure_runtime(target=hub, start=False)
            registry = root / 'register.json'
            saved = json.loads(registry.read_bytes())
            saved['nodes'][0]['focus'] = _url('content/new.md', 'section')
            registry.write_text(json.dumps(saved))
            runtime.ensure_runtime(start=False)
            self.assertEqual(json.loads(registry.read_bytes()), saved)
            projects = runtime.manifest(root)['projects']
            view = runtime.Registry(registry).view(projects)
            self.assertEqual(view['nodes'][0]['focus'], saved['nodes'][0]['focus'])
            for target in (root, hub / '.docpro', hub):
                with self.assertRaises(ValueError):
                    runtime.ensure_runtime(target=target, documents=True, start=False)
            self.assertFalse((self.workspace / 'AGENTS.md').exists())
            self.assertFalse((hub / 'docpro').exists())
            config = hub / 'docpro.config.json'
            config.write_text(config.read_text().replace('global-test', 'other-id'))
            with self.assertRaises(ValueError):
                runtime.ensure_runtime(start=False)
            self.assertEqual(json.loads(registry.read_bytes()), saved)

    def test_offline_upgrade_conflict_and_rollback(self):
        hub = self.workspace / '.docpro'
        stage = self.workspace / 'stage'
        runtime.ensure_runtime(self.root, self.project(), start=False)
        before = (self.root / 'register.json').read_bytes()
        self.root.rename(hub)
        with patch.object(Path, 'home', return_value=self.workspace):
            with self.assertRaises(ValueError):
                runtime.ensure_runtime(start=False)
            hub.rename(stage)
            new = runtime.runtime_root()
            new.parent.mkdir(parents=True)
            stage.rename(new)
            (hub / 'register.json').write_text('conflict')
            with self.assertRaises(ValueError):
                runtime.ensure_runtime(start=False)
            self.assertEqual((hub / 'register.json').read_text(), 'conflict')
            (hub / 'register.json').unlink()
            with patch.object(runtime, 'dependencies', side_effect=RuntimeError):
                with self.assertRaises(RuntimeError):
                    runtime.ensure_runtime(start=False)
            new.rename(stage)
            new.parent.rmdir()
            hub.rmdir()
            stage.rename(hub)
            self.assertEqual((hub / 'register.json').read_bytes(), before)
            hub.rename(stage)
            new.parent.mkdir(parents=True)
            stage.rename(new)
            runtime.ensure_runtime(start=False)
            self.assertEqual((new / 'register.json').read_bytes(), before)

    def test_fresh_runtime_is_private_and_repeatable(self):
        with patch.object(Path, 'home', return_value=self.workspace):
            runtime.ensure_runtime(start=False)
            runtime.ensure_runtime(start=False)
            self.assertTrue((runtime.runtime_root() / '.managed').is_file())
            self.assertFalse((self.workspace / 'AGENTS.md').exists())

    def test_project_and_runtime_may_not_nest(self):
        runtime.prepare_root(self.root)
        nested = self.root / 'sample'
        nested.mkdir()
        with self.assertRaisesRegex(ValueError, '相互独立'):
            runtime.ensure_runtime(self.root, nested, start=False)
        with self.assertRaisesRegex(ValueError, '相互独立'):
            runtime.ensure_runtime(self.root, self.workspace, start=False)
        self.deps.assert_not_called()

    def test_skill_templates_are_not_registered_as_real_projects(self):
        with self.assertRaisesRegex(ValueError, '技能模板和案例'):
            runtime.ensure_runtime(self.root, runtime.SKILL / 'assets/templates/general', start=False)
        self.deps.assert_not_called()
        self.assertFalse((self.root / 'projects.json').exists())

    def test_sources_are_not_copied_or_modified_and_no_packages_are_generated(self):
        project = self.project()
        private = project / '.docpro/private.md'
        source = project / 'sources/unpublished.md'
        source.write_text('unpublished private source')
        before = {p: p.read_bytes() for p in project.rglob('*') if p.is_file()}
        runtime.ensure_runtime(self.root, project, start=False)
        self.assertTrue(all(p.read_bytes() == data for p, data in before.items()))
        self.assertEqual(self.runner.call_args.args[0]['source'], str(project))
        self.assertEqual(list((self.root / 'projects').iterdir()), [])
        self.assertFalse(any(p.name == 'private.md' for p in self.root.rglob('*')))
        private.write_text('changed private note')
        source.write_text('changed unpublished source')
        runtime.ensure_runtime(self.root, project, start=False)
        self.assertEqual(self.runner.call_count, 2)

    def test_declared_asset_change_rebuilds_but_escape_is_rejected(self):
        project = self.project()
        asset = project / 'sources/figure.svg'
        asset.write_text('<svg/>')
        config = json.loads((project / 'docpro.config.json').read_text(encoding='utf-8'))
        config['publish']['assets'] = ['sources/figure.svg']
        (project / 'docpro.config.json').write_text(json.dumps(config), encoding='utf-8')
        runtime.ensure_runtime(self.root, project, start=False)
        asset.write_text('<svg>changed</svg>')
        runtime.ensure_runtime(self.root, project, start=False)
        self.assertEqual(self.runner.call_count, 2)
        config['publish']['assets'] = ['../outside.svg']
        (project / 'docpro.config.json').write_text(json.dumps(config), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '路径无效'):
            runtime.ensure_runtime(self.root, project, start=False)
        self.assertEqual(self.runner.call_count, 3)

    def test_concurrent_prepare_is_safe_and_does_not_rewrite_marker(self):
        with ThreadPoolExecutor(max_workers=8) as pool:
            roots = list(pool.map(lambda _: runtime.prepare_root(self.root), range(16)))
        self.assertTrue(all(p == self.root for p in roots))
        marker = self.root / '.managed'
        before = marker.stat().st_mtime_ns
        runtime.prepare_root(self.root)
        self.assertEqual(marker.read_text(encoding='utf-8'), runtime.MARKER)
        self.assertEqual(marker.stat().st_mtime_ns, before)

    def run_cli(self, arguments, error=None, result_target=None):
        result = {'target': str(result_target or self.workspace / 'new/docpro'), 'guidance_pending': []}
        output, errors = StringIO(), StringIO()
        with patch.object(sys, 'argv', ['docpro.py', *arguments]), \
                patch.object(docpro, 'initialize', return_value=result) as initializer, \
                patch.object(runtime, 'ensure_runtime', return_value={'url': 'http://127.0.0.1:39871/'}, side_effect=error) as ensure, \
                redirect_stdout(output), redirect_stderr(errors):
            code = docpro.main()
        return code, json.loads(output.getvalue()), errors.getvalue(), initializer, ensure

    def test_cli_init_automatically_registers(self):
        args = ['init', str(self.workspace / 'new'), '--template', 'research', '--title', '测试']
        code, result, _, initializer, ensure = self.run_cli(args)
        self.assertEqual(code, 0)
        self.assertIn('reader', result)
        self.assertEqual(initializer.call_args.args[0], self.workspace / 'new/docpro')
        self.assertEqual(initializer.call_args.args[3], self.workspace / 'new')
        ensure.assert_called_once_with(target=self.workspace / 'new/docpro', kind='research')

    def test_cli_registers_the_resolved_initializer_result(self):
        args = ['init', str(self.workspace / 'new'), '--template', 'general', '--title', '测试']
        actual = self.workspace / 'resolved/docpro'
        code, _, _, _, ensure = self.run_cli(args, result_target=actual)
        self.assertEqual(code, 0)
        ensure.assert_called_once_with(target=actual, kind='general')

    def test_cli_init_can_defer_registration_for_content_migration(self):
        args = ['init', str(self.workspace / 'new'), '--template', 'research', '--title', '测试',
                '--no-register', '--project-id', 'existing-id']
        code, result, _, initializer, ensure = self.run_cli(args)
        self.assertEqual(code, 0)
        self.assertNotIn('reader', result)
        self.assertEqual(initializer.call_args.args[4], 'existing-id')
        ensure.assert_not_called()

    def test_cli_rejects_removed_standalone_mode(self):
        args = ['init', str(self.workspace / 'new'), '--template', 'research', '--title', '测试', '--standalone']
        with redirect_stderr(StringIO()):
            with self.assertRaises(SystemExit) as failure:
                self.run_cli(args)
        self.assertEqual(failure.exception.code, 2)

    def test_cli_example_registers_only_the_new_copy(self):
        args = ['assemble-example', str(self.workspace / 'new'), '--example', 'meiruier']
        code, _, _, initializer, ensure = self.run_cli(args)
        self.assertEqual(code, 0)
        self.assertEqual(initializer.call_args.args[0], self.workspace / 'new/docpro')
        self.assertEqual(initializer.call_args.args[3], self.workspace / 'new')
        ensure.assert_called_once_with(target=self.workspace / 'new/docpro', kind='software')

    def test_cli_runtime_failure_reports_preserved_project_and_resume(self):
        args = ['init', str(self.workspace / 'new'), '--template', 'general', '--title', '测试']
        code, result, errors, initializer, _ = self.run_cli(args, RuntimeError('npm unavailable'))
        self.assertEqual(code, 2)
        self.assertEqual(result['reader_pending'], 'npm unavailable')
        self.assertIn('不要重复 init', errors)
        self.assertEqual(initializer.call_count, 1)

if __name__ == '__main__':
    unittest.main()
