from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import docpro
import offline


class OfflineExport(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=docpro.SKILL.parent)
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.project = self.root / '资料 库'
        self.dest = self.root / '读者 版'
        docpro.initialize(self.project, docpro.TEMPLATES / 'general', '展馆')
        self.reader = docpro.READER

    def test_exclusive_even_if_empty_directory_appears(self):
        staged = self.root / 'dist'
        staged.mkdir()
        self.dest.mkdir()
        with self.assertRaises(OSError):
            offline.publish_new(staged, self.dest)
        self.assertTrue(staged.is_dir())

    def test_missing_dependencies(self):
        with patch.object(Path, 'home', return_value=self.root):
            reader = self.root / 'tool/assets/reader'
            reader.mkdir(parents=True)
            for name in ('package.json', 'package-lock.json'):
                (reader / name).write_text('{}')
            with self.assertRaisesRegex(ValueError, '依赖'):
                offline.export_site(reader, self.project, self.dest)
        self.assertFalse(self.dest.exists())

    def test_isolation_and_failure(self):
        modules = self.root / 'modules'
        (modules / 'vite/bin').mkdir(parents=True)
        (modules / 'vite/bin/vite.js').touch()
        with patch.object(offline, 'existing_modules', return_value=modules), \
                patch.object(shutil, 'which', return_value='node'), \
                patch.object(subprocess, 'run', return_value=subprocess.CompletedProcess([], 1, '', 'compile error')):
            with self.assertRaisesRegex(ValueError, 'compile error'):
                offline.export_site(self.reader, self.project, self.dest)
            with self.assertRaisesRegex(ValueError, '之外'):
                offline.export_site(self.reader, self.project, self.project / 'out')
        self.assertFalse(self.dest.exists())
        self.assertFalse(list(self.root.glob('.docpro-export-*')))

    def test_standalone_site(self):
        if not (self.reader / 'node_modules').is_dir():
            self.skipTest('requires existing frontend dependencies')
        (self.project / 'vite.config.ts').write_text('throw Error("project code executed")')
        (self.project / '.docpro/private.md').write_text('PRIVATE-TEST')
        before = {p:p.read_bytes() for p in self.project.rglob('*') if p.is_file()}
        command = [sys.executable, '-B', str(docpro.SKILL / 'scripts/docpro.py'), 'export',
                   str(self.project), str(self.dest)]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('index.html', result.stdout)
        self.assertTrue((self.dest / 'index.html').is_file())
        self.assertTrue(list((self.dest / 'search-chunks').glob('*.js')))
        self.assertFalse(any(b'PRIVATE-TEST' in p.read_bytes() for p in self.dest.rglob('*') if p.is_file()))
        self.assertEqual(before, {p:p.read_bytes() for p in self.project.rglob('*') if p.is_file()})
        self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
