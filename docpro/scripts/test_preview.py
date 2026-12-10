"""Check preview isolation and discovery without npm or the original project."""
from contextlib import contextmanager, redirect_stdout
from io import StringIO
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
import preview


class PreviewTests(unittest.TestCase):
    def setUp(self):
        work = preview.SKILL / '.work'
        work.mkdir(exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix='preview-test-', dir=work))

    def tearDown(self):
        shutil.rmtree(self.root)

    def test_line_endings_reuse_reader_but_do_not_change_binary_hashes(self):
        source = self.root / 'main.ts'
        image = self.root / 'cover.jpg'
        with patch.object(preview, 'READER', self.root):
            source.write_bytes(b'export {}\r\n')
            image.write_bytes(b'\x00\r\n')
            first = preview.fingerprint(self.root)
            source.write_bytes(b'export {}\n')
            self.assertEqual(preview.fingerprint(self.root), first)
            image.write_bytes(b'\x00\n')
            self.assertNotEqual(preview.fingerprint(self.root), first)

    def test_reader_edits_and_stable_ids_without_source_writes(self):
        reader = self.root / 'reader'
        (reader / 'src').mkdir(parents=True)
        (reader / 'src/main.ts').write_text('unreleased edit')
        item = preview.entries()[0]
        before = {str(p): p.read_bytes() for base in [reader, item['source']]
                  for p in base.rglob('*') if p.is_file()}
        ids = []
        with patch.object(preview, 'READER', reader):
            for name in ['first', 'second']:
                target = self.root / name
                target.mkdir()
                preview.assemble(item, target)
                self.assertEqual((target / 'src/main.ts').read_text(encoding='utf-8'), 'unreleased edit')
                config = json.loads((target / 'docpro.config.json').read_text(encoding='utf-8'))
                ids.append(config['project']['id'])
                self.assertNotIn('{{PROJECT_TITLE}}', (target / 'content/首页.md').read_text(encoding='utf-8'))
        self.assertEqual(ids[0], ids[1])
        self.assertTrue(all(Path(p).read_bytes() == b for p, b in before.items()))

    def test_new_examples_are_discovered_and_preview_launcher_not_copied(self):
        case = self.root / 'references/examples/research/trial'
        case.mkdir(parents=True)
        (case / 'docpro.config.json').write_text('{"project":{"title":"试验案例"}}', encoding='utf-8')
        (case / 'index.html').write_text('preview launcher')
        (case / 'dist').mkdir()
        (case / 'dist/index.html').write_text('compiled preview')
        with patch.object(preview, 'SKILL', self.root):
            items = preview.entries()
            self.assertEqual(len(items), 5)
            target = self.root / 'copy'
            target.mkdir()
            (target / 'index.html').write_text('reader entry')
            preview.copy_tree(case, target, exclude={'index.html'})
            self.assertEqual((target / 'index.html').read_text(encoding='utf-8'), 'reader entry')
            self.assertFalse((target / 'dist').exists())
            shutil.rmtree(case)
            self.assertEqual(len(preview.entries()), 4)

    def test_unknown_cache_is_preserved(self):
        cache = self.root / '.preview'
        cache.mkdir()
        user_file = cache / 'notes.md'
        user_file.write_text('user work')
        with patch.object(preview, 'PREVIEW', cache):
            with self.assertRaises(ValueError):
                preview.prepare_cache()
        self.assertEqual(user_file.read_text(encoding='utf-8'), 'user work')

    def test_generated_gallery_is_retired_but_unknown_homepage_is_preserved(self):
        cache = self.root / '.preview'
        cache.mkdir()
        output = self.root / 'index.html'
        generated = '<!-- ' + preview.MARKER + ' -->generated gallery'
        output.write_text(generated, encoding='utf-8')
        with patch.object(preview, 'SKILL', self.root), patch.object(preview, 'PREVIEW', cache):
            preview.retire_gallery()
            self.assertFalse(output.exists())
            self.assertEqual((cache / 'retired-gallery.html').read_text(encoding='utf-8'), generated)
            output.write_text('user-owned homepage')
            with self.assertRaisesRegex(ValueError, '非生成入口'):
                preview.retire_gallery()
            self.assertEqual(output.read_text(encoding='utf-8'), 'user-owned homepage')
            self.assertEqual((cache / 'retired-gallery.html').read_text(encoding='utf-8'), generated)

    @contextmanager
    def build_fixture(self):
        """Exercise real orchestration; only external compilation is simulated."""
        reader = self.root / 'assets/reader'
        templates = self.root / 'assets/templates'
        cache = self.root / '.preview'
        modules = self.root / 'test-dependencies/node_modules'
        (reader / 'src').mkdir(parents=True)
        (reader / 'src/main.ts').write_text('reader implementation')
        (reader / 'index.html').write_text('reader entry')
        (modules / '.bin').mkdir(parents=True)
        brand = self.root / 'assets/brand'
        brand.mkdir(parents=True)
        (brand / 'logo.svg').write_text('<svg/>')
        sources = {kind: templates / kind for kind in preview.TYPES}
        sources['case'] = self.root / 'references/examples/software/demo'
        for name, source in sources.items():
            (source / 'content').mkdir(parents=True)
            (source / 'content/首页.md').write_text('# {{PROJECT_TITLE}}\n' + name, encoding='utf-8')
            (source / 'docpro.config.json').write_text(json.dumps({
                'project': {'id': name, 'title': name}, 'home': 'content/首页.md',
            }), encoding='utf-8')

        def compile_stub(command, cwd, log):
            if Path(command[0]).name == 'vite':
                output = Path(command[command.index('--outDir') + 1])
                output.mkdir(parents=True)
                (output / 'index.html').write_text('shared reader')
            elif command[0] == 'node':
                source = Path(command[command.index('--project-root') + 1])
                output = Path(command[command.index('--output-dir') + 1])
                output.mkdir(parents=True)
                config = json.loads((source / 'docpro.config.json').read_text(encoding='utf-8'))
                payload = {'config': config, 'pages': [{'id': config['home']}]}
                (output / 'content.js').write_text('window.DOCPRO_CONTENT=' + json.dumps(payload) + ';\n', encoding='utf-8')
            else:
                self.assertEqual(Path(command[0]).name, 'tsc')

        with patch.object(preview, 'SKILL', self.root), patch.object(preview, 'READER', reader), \
                patch.object(preview, 'TEMPLATES', templates), patch.object(preview, 'PREVIEW', cache), \
                patch.object(preview, 'dependencies', return_value=modules), \
                patch.object(preview, 'run', side_effect=compile_stub) as runner, redirect_stdout(StringIO()):
            yield cache, runner, sources, reader

    @staticmethod
    def build_calls(runner, executable):
        return [call for call in runner.call_args_list if Path(call.args[0][0]).name == executable]

    def test_five_projects_compile_reader_once_and_unchanged_inputs_reuse(self):
        with self.build_fixture() as (cache, runner, sources, reader):
            originals = {file: file.read_bytes() for source in [reader, *sources.values()]
                         for file in source.rglob('*') if file.is_file()}
            preview.build_all()
            first = json.loads((cache / 'projects.json').read_text(encoding='utf-8'))
            self.assertEqual(len(first['projects']), 5)
            self.assertEqual(len(self.build_calls(runner, 'vite')), 1)
            self.assertEqual(len(self.build_calls(runner, 'node')), 5)
            self.assertTrue((cache / first['sharedDir'] / 'index.html').is_file())
            self.assertTrue(all((cache / project['dataDir'] / 'content.js').is_file() for project in first['projects']))

            preview.build_all()
            second = json.loads((cache / 'projects.json').read_text(encoding='utf-8'))
            self.assertEqual(first, second)
            self.assertEqual(len(self.build_calls(runner, 'vite')), 1)
            self.assertEqual(len(self.build_calls(runner, 'node')), 5)
            self.assertTrue(all(file.read_bytes() == data for file, data in originals.items()))

    def test_only_rebuilds_selected_content_and_preserves_other_metadata(self):
        with self.build_fixture() as (cache, runner, sources, reader):
            preview.build_all()
            first = json.loads((cache / 'projects.json').read_text(encoding='utf-8'))
            before = {p['id']: p for p in first['projects']}
            (reader / 'src/main.ts').write_text('updated reader implementation')
            (sources['research'] / 'content/首页.md').write_text('# 科研更新', encoding='utf-8')
            (sources['software'] / 'content/首页.md').write_text('# 软件工程更新', encoding='utf-8')
            runner.reset_mock()

            preview.build_all('research')
            current = json.loads((cache / 'projects.json').read_text(encoding='utf-8'))
            self.assertNotEqual(first['sharedDir'], current['sharedDir'])
            self.assertEqual(len(self.build_calls(runner, 'vite')), 1)
            content_calls = self.build_calls(runner, 'node')
            self.assertEqual(len(content_calls), 1)
            self.assertIn('template-research', content_calls[0].args[0][content_calls[0].args[0].index('--project-root') + 1])
            for project in current['projects']:
                if project['type'] != 'research':
                    self.assertEqual(project, before[project['id']])
                else:
                    self.assertNotEqual(project['dataDir'], before[project['id']]['dataDir'])

            runner.reset_mock()
            preview.build_all()
            self.assertEqual(len(self.build_calls(runner, 'vite')), 0)
            self.assertEqual(len(self.build_calls(runner, 'node')), 4)


if __name__ == '__main__':
    unittest.main()
