"""Behavior checks for the initializer; uses only an isolated skill work directory."""
import importlib.util
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location('docpro', Path(__file__).with_name('docpro.py'))
docpro = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(docpro)


class DocproTests(unittest.TestCase):
    def setUp(self):
        workspace = docpro.SKILL / '.work'
        workspace.mkdir(exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix='script-test-', dir=workspace))

    def tearDown(self):
        shutil.rmtree(self.root)

    def initialize(self, name='project', template='software', owner=None):
        target = self.root / name
        result = docpro.initialize(target, docpro.TEMPLATES / template, '测试项目', owner)
        self.assertFalse(result['guidance_pending'])
        return target, result

    def cli(self, arguments, cwd=None):
        output, errors = StringIO(), StringIO()
        with patch.object(sys, 'argv', ['docpro.py', *arguments]), \
                patch.object(docpro.Path, 'cwd', return_value=cwd or self.root), \
                redirect_stdout(output), redirect_stderr(errors):
            code = docpro.main()
        return code, json.loads(output.getvalue()) if output.getvalue().strip() else None, errors.getvalue()

    def init_cli(self, *arguments, cwd=None):
        return self.cli(['init', *map(str, arguments), '--template', 'software',
                         '--title', '测试项目', '--no-register'], cwd=cwd)

    def test_all_templates_have_isolated_id_and_dark_index(self):
        ids = set()
        for kind in ['software', 'operations', 'research', 'general']:
            target, result = self.initialize(kind, kind)
            config = docpro.read_json(target / 'docpro.config.json')
            self.assertEqual(config['project']['title'], '测试项目')
            self.assertIn('测试项目', (target / 'content/首页.md').read_text(encoding='utf-8'))
            self.assertTrue((target / 'public/brand/logo.svg').is_file())
            self.assertIn('.docpro/work/', (target / '.gitignore').read_text(encoding='utf-8'))
            self.assertTrue(docpro.read_json(target / '.docpro/index.json')['topics'])
            for name in ['src', 'index.html', 'package.json', 'node_modules', 'dist', 'tests', '.docpro/baseline.json']:
                self.assertFalse((target / name).exists(), name)
            ids.add(result['project_id'])
            for f in (target / 'content').rglob('*.md'):
                self.assertNotIn('{{PROJECT_TITLE}}', f.read_text(encoding='utf-8'))
        self.assertEqual(len(ids), 4)

    def test_refuses_existing_content(self):
        target, _ = self.initialize()
        old = (target / 'content/首页.md').read_bytes()
        with self.assertRaises(ValueError):
            docpro.initialize(target, docpro.TEMPLATES / 'software', '覆盖')
        self.assertEqual(old, (target / 'content/首页.md').read_bytes())

    def test_explicit_project_id_matches_guidance_marker(self):
        target = self.root / 'migrated'
        result = docpro.initialize(target, docpro.TEMPLATES / 'general', '迁移工程', project_id='existing-id')
        self.assertEqual(result['project_id'], 'existing-id')
        self.assertEqual(docpro.read_json(target / 'docpro.config.json')['project']['id'], 'existing-id')
        self.assertIn('cfushn_docpro:existing-id:begin', (target / 'AGENTS.md').read_text(encoding='utf-8'))
        with self.assertRaises(ValueError):
            docpro.initialize(self.root / 'invalid', docpro.TEMPLATES / 'general', '无效', project_id='bad/id')

    def test_guidance_is_idempotent_and_preserves_other_rules(self):
        original = '# 用户规则\n\n保留原文。\n'.encode()
        (self.root / 'AGENTS.md').write_bytes(original)
        target, _ = self.initialize(owner=self.root)
        root_before = (self.root / 'AGENTS.md').read_bytes()
        own_before = (target / 'AGENTS.md').read_bytes()
        result = docpro.install_guidance(target, self.root)
        self.assertTrue(all(not x['changed'] for x in result['written']))
        self.assertEqual(root_before, (self.root / 'AGENTS.md').read_bytes())
        self.assertEqual(own_before, (target / 'AGENTS.md').read_bytes())
        self.assertTrue(root_before.startswith(original))

    def test_project_memory_resolves_to_one_index_on_init_and_upgrade(self):
        for name, folder in [('default', 'docpro'), ('custom', '手册/项目资料')]:
            with self.subTest(folder=folder):
                owner = self.root / name
                owner.mkdir()
                docs = owner / folder
                args = [owner] if name == 'default' else [docs, '--owner-root', owner]
                code, result, error = self.init_cli(*args)
                self.assertEqual(code, 0, error)
                entries = {owner / 'AGENTS.md': f'{folder}/.docpro', docs / 'AGENTS.md': '.docpro'}
                original = {file: file.read_text(encoding='utf-8') for file in entries}
                for file, path in entries.items():
                    note = docpro.PROJECT_MEMORY_NOTE.format(path=path)
                    self.assertEqual(original[file].count(note), 1)
                    self.assertIn(f'`{path}/index.json`', note)
                    self.assertTrue((file.parent / path / 'index.json').samefile(docs / '.docpro/index.json'))
                    # Simulate a pre-upgrade managed block surrounded by user rules.
                    docpro.merge_guidance(file, result['project_id'], '旧版指南')
                    file.write_text('前言\n' + file.read_text(encoding='utf-8') + '附注\n', encoding='utf-8')
                for changed in [True, False]:
                    upgrade = docpro.install_guidance(docs, owner)
                    self.assertEqual([item['changed'] for item in upgrade['written']], [changed, changed])
                    for file in entries:
                        self.assertEqual(file.read_text(encoding='utf-8'), '前言\n' + original[file] + '附注\n')

    def test_guidance_uses_configured_nested_home_in_both_entries(self):
        target, _ = self.initialize()
        config = docpro.read_json(target / 'docpro.config.json')
        config['home'] = 'content/01-课程内容/首页.md'
        docpro.write_json(target / 'docpro.config.json', config)
        docpro.install_guidance(target, self.root)
        self.assertIn('project/content/01-课程内容/首页.md', (self.root / 'AGENTS.md').read_text(encoding='utf-8'))
        self.assertIn('content/01-课程内容/首页.md', (target / 'AGENTS.md').read_text(encoding='utf-8'))
        self.assertNotIn('content/首页.md', (target / 'AGENTS.md').read_text(encoding='utf-8'))

    def test_permission_failure_returns_copyable_guidance(self):
        target, _ = self.initialize()
        with patch.object(docpro, 'merge_guidance', side_effect=PermissionError('read only')):
            result = docpro.install_guidance(target)
        self.assertEqual(len(result['guidance_pending']), 1)
        item = result['guidance_pending'][0]
        self.assertEqual(item['path'], str(target / 'AGENTS.md'))
        self.assertIn('文档工程维护约定', item['block'])
        self.assertIn(':begin -->', item['block'])

    def test_malformed_guidance_is_not_overwritten(self):
        target, result = self.initialize()
        f = target / 'AGENTS.md'
        f.write_text('用户编辑\n' + docpro.marker(result['project_id'])[0] + '\n正文', encoding='utf-8')
        before = f.read_bytes()
        with self.assertRaises(ValueError):
            docpro.install_guidance(target)
        self.assertEqual(before, f.read_bytes())

    def test_cli_isolates_documents_and_preserves_business_workspace(self):
        project = self.root / 'business'
        project.mkdir()
        business = {'main.py': b'print("keep")\n', 'README.md': '主体项目说明\n'.encode(),
                    '.gitignore': b'build/\n', 'sources/original.bin': b'\x00\x01\xff'}
        for name, payload in business.items():
            path = project / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(payload)
        (project / 'AGENTS.md').write_text('# 原项目规范\n\n保留原来的约束。\n', encoding='utf-8')
        code, result, error = self.init_cli(project)
        self.assertEqual(code, 0, error)
        docs = project / 'docpro'
        self.assertEqual(result['target'], str(docs))
        for name, payload in business.items():
            self.assertEqual((project / name).read_bytes(), payload)
        for name in ['content', 'public', '.docpro', 'docpro.config.json']:
            self.assertFalse((project / name).exists(), name)
            self.assertTrue((docs / name).exists(), name)
        root_rules = (project / 'AGENTS.md').read_text(encoding='utf-8')
        self.assertTrue(root_rules.startswith('# 原项目规范\n\n保留原来的约束。'))
        self.assertIn(f'`{docpro.SKILL.name}` 技能', root_rules)
        for entry in ['docpro/content/首页.md', 'docpro/AGENTS.md', 'docpro/.docpro/入口.md']:
            self.assertIn(entry, root_rules)
            self.assertTrue((project / entry).is_file())
        config = docpro.read_json(docs / 'docpro.config.json')
        self.assertEqual(config['home'], 'content/首页.md')
        for path in [config['home'], *config['documents']]:
            self.assertTrue((docs / path).is_file(), path)
        for topic in docpro.read_json(docs / '.docpro/index.json')['topics']:
            for path in [topic['primary'], *topic['supplements'], *topic['related']]:
                self.assertTrue((docs / path).is_file(), path)

    def test_cli_without_target_uses_nearest_project_guidance(self):
        (self.root / 'AGENTS.md').write_text('# 外层项目\n', encoding='utf-8')
        project = self.root / 'nested'
        work = project / 'src/deeper'
        work.mkdir(parents=True)
        (project / 'AGENTS.md').write_text('# 近处项目\n', encoding='utf-8')
        code, result, error = self.init_cli(cwd=work)
        self.assertEqual(code, 0, error)
        self.assertEqual(result['target'], str(project / 'docpro'))
        self.assertFalse((work / 'docpro').exists())
        self.assertFalse((self.root / 'docpro').exists())

    def test_cli_without_guidance_falls_back_to_cwd(self):
        # The test workspace can itself sit below an outer project's AGENTS.md.
        is_file = Path.is_file

        def within_fixture(path):
            if path.name == 'AGENTS.md' and path.parent in self.root.parents:
                return False
            return is_file(path)

        with patch.object(Path, 'is_file', within_fixture):
            code, result, error = self.init_cli(cwd=self.root)
        self.assertEqual(code, 0, error)
        self.assertEqual(result['target'], str(self.root / 'docpro'))
        self.assertTrue((self.root / 'AGENTS.md').is_file())

    def test_explicit_docpro_target_and_repeated_init_do_not_nest(self):
        docs = self.root / 'business/docpro'
        code, result, error = self.init_cli(docs)
        self.assertEqual(code, 0, error)
        self.assertEqual(result['target'], str(docs))
        config_before = (docs / 'docpro.config.json').read_bytes()
        for arguments, cwd in [([docs], self.root), ([docs.parent], self.root), ([], docs / 'content')]:
            with self.subTest(arguments=arguments):
                code, _, _ = self.init_cli(*arguments, cwd=cwd)
                self.assertEqual(code, 1)
                self.assertEqual((docs / 'docpro.config.json').read_bytes(), config_before)
                self.assertFalse((docs / 'docpro').exists())

    def test_cli_keeps_explicit_custom_document_root_compatible(self):
        project = self.root / 'business'
        project.mkdir()
        docs = project / 'manuals'
        code, result, error = self.init_cli(docs, '--owner-root', project)
        self.assertEqual(code, 0, error)
        self.assertEqual(result['target'], str(docs))
        self.assertIn('manuals/AGENTS.md', (project / 'AGENTS.md').read_text(encoding='utf-8'))
        self.assertFalse((docs / 'docpro').exists())

    def test_cli_owner_without_target_uses_owner_docpro(self):
        project = self.root / 'business'
        project.mkdir()
        code, result, error = self.init_cli('--owner-root', project)
        self.assertEqual(code, 0, error)
        self.assertEqual(result['target'], str(project / 'docpro'))

    def test_cli_rejects_owner_outside_document_tree(self):
        owner = self.root / 'owner'
        owner.mkdir()
        rules = owner / 'AGENTS.md'
        rules.write_text('# 原有约束\n', encoding='utf-8')
        code, _, _ = self.init_cli(self.root / 'outside', '--owner-root', owner)
        self.assertEqual(code, 1)
        self.assertEqual(rules.read_text(encoding='utf-8'), '# 原有约束\n')

    def test_cli_does_not_reinitialize_legacy_document_root(self):
        legacy, _ = self.initialize('legacy')
        before = {p.relative_to(legacy): p.read_bytes() for p in legacy.rglob('*') if p.is_file()}
        for arguments, cwd in [([legacy], self.root), ([], legacy / 'content')]:
            with self.subTest(arguments=arguments):
                code, _, _ = self.init_cli(*arguments, cwd=cwd)
                self.assertEqual(code, 1)
                self.assertFalse((legacy / 'docpro').exists())
                self.assertEqual({p.relative_to(legacy): p.read_bytes() for p in legacy.rglob('*') if p.is_file()}, before)

    def test_cli_guidance_resolves_project_and_document_roots_idempotently(self):
        project = self.root / 'business'
        code, _, error = self.init_cli(project)
        self.assertEqual(code, 0, error)
        docs = project / 'docpro'
        before = {p: p.read_bytes() for p in [project / 'AGENTS.md', docs / 'AGENTS.md']}
        for target in [project, docs]:
            code, result, error = self.cli(['install-guidance', str(target)])
            self.assertEqual(code, 0, error)
            self.assertEqual({item['path'] for item in result['written']}, {str(p) for p in before})
            self.assertTrue(all(not item['changed'] for item in result['written']))
            self.assertEqual({p: p.read_bytes() for p in before}, before)
        legacy, _ = self.initialize('legacy')
        code, result, error = self.cli(['install-guidance', str(legacy)])
        self.assertEqual(code, 0, error)
        self.assertEqual([item['path'] for item in result['written']], [str(legacy / 'AGENTS.md')])

if __name__ == '__main__':
    unittest.main()
