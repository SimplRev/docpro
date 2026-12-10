"""Portable regression checks. No changes to the actual user login settings."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import native_platform as native
import preview_server as server
import runtime
import runtime_autostart as auto


class NativeTests(unittest.TestCase):
    def setUp(self):
        parent = runtime.SKILL / '.work'
        parent.mkdir(exist_ok=True)
        directory = tempfile.TemporaryDirectory(dir=parent, prefix='中文 # & % ')
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def test_lock_contends_between_processes_and_releases(self):
        path = self.root / '独占.lock'
        code = ('from native_platform import exclusive_lock\n'
                'import sys\nfrom pathlib import Path\n'
                'try:\n with exclusive_lock(Path(sys.argv[1]), wait=False): pass\n'
                'except BlockingIOError: sys.exit(7)')
        def attempt():
            return subprocess.run([sys.executable, '-B', '-c', code, str(path)],
                                  cwd=Path(__file__).parent, timeout=5).returncode
        with native.exclusive_lock(path):
            self.assertEqual(attempt(), 7)
        self.assertEqual(attempt(), 0)

    def test_installed_helpers_are_complete_and_versioned(self):
        runtime.prepare_root(self.root)
        runtime.install_service(self.root)
        script = self.root / 'service/preview_server.py'
        self.assertEqual(server.backend_version(script), server.BACKEND_VERSION)
        helper = script.with_name('native_platform.py')
        helper.write_bytes(helper.read_bytes() + b'\n# new backend\n')
        self.assertNotEqual(server.backend_version(script), server.BACKEND_VERSION)
        helper.unlink()
        with self.assertRaises(FileNotFoundError):
            server.backend_version(script)

    def test_path_boundaries(self):
        for name in ['../x', 'a/../b', 'C:/private', 'a/D:secret', r'a\b', 'a//b']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                server.safe_child(self.root, name)
        self.assertEqual(server.safe_child(self.root, '中文 #&%/笔记.md'), self.root / '中文 #&%/笔记.md')

    def test_windows_autostart_is_scoped_to_implicit_root(self):
        with patch.object(runtime.sys, 'platform', 'win32'), patch.object(runtime, 'runtime_root', return_value=self.root), \
             patch.object(runtime.shutil, 'which', return_value='node'), \
             patch.object(runtime, 'dependencies'), patch.object(runtime, 'build_reader', return_value=(
                 'v', self.root / '工作', self.root / 'shared/v')), patch.object(runtime, 'start_windows',
                 return_value={'url': 'http://127.0.0.1:9393/'}) as win, patch.object(runtime, 'start_service',
                 return_value={'url': 'http://127.0.0.1:9999/'}) as manual:
            runtime.ensure_runtime(self.root)
            win.assert_not_called()
            manual.assert_called_once_with(self.root, port=0)
            runtime.ensure_runtime()
            win.assert_called_once_with(self.root)
            self.assertEqual(server.manifest(self.root)['sharedDir'], 'shared/v')

    def test_windows_typora_uses_separate_original_paths_and_missing_is_clear(self):
        with patch.object(sys, 'platform', 'win32'), patch.object(native, 'find_typora', return_value=None), \
             patch.object(subprocess, 'Popen') as spawn:
            with self.assertRaisesRegex(ValueError, 'Typora'):
                native.open_typora(self.root, None)
            spawn.assert_not_called()
            with patch.object(native, 'find_typora', return_value='Typora.exe'):
                page = self.root / '章节 & 空格.md'
                native.open_typora(self.root, page)
                self.assertEqual(spawn.call_args.args[0], ['Typora.exe', str(self.root), str(page)])
                self.assertNotIn('shell', spawn.call_args.kwargs)

    def test_browser_unavailable_keeps_url_visible(self):
        from io import StringIO
        with patch.object(native.webbrowser, 'open', return_value=False), patch.object(sys, 'stderr', StringIO()) as output:
            native.open_browser('http://127.0.0.1:9393/')
            self.assertIn('http://127.0.0.1:9393/', output.getvalue())

    def test_linux_desktop(self):
        with patch.object(sys, 'platform', 'linux'), patch.object(native.shutil, 'which', return_value='/bin/xdg-open'), \
             patch.object(subprocess, 'run') as run:
            native.open_folder(self.root)
            self.assertEqual(run.call_args.args[0], ['/bin/xdg-open', str(self.root)])
            with patch.object(native.shutil, 'which', return_value=None):
                with self.assertRaisesRegex(ValueError, 'xdg-open'):
                    native.open_folder(self.root)

    def test_login_command_rejects_foreign_owner(self):
        command = auto.windows_command(self.root, self.root / 'Python 3/pythonw.exe')
        self.assertIn('preview_server.py', command)
        self.assertTrue(auto.owns_windows_command(self.root, command))
        self.assertFalse(auto.owns_windows_command(self.root, command + ' --other'))
        self.assertFalse(auto.owns_windows_command(self.root / 'other', command))
        self.assertFalse(auto.owns_windows_command(self.root, 'unrelated.exe'))

    def test_setup_preserves_focus_for_pages_newer_than_manifest(self):
        from preview_registry import Registry, _url
        registry = Registry(self.root / 'register.json')
        project = {'source': str(self.root), 'id': 'live', 'type': 'general', 'title': '文档',
                   'home': 'home.md', 'pages': ['home.md'], 'live': True}
        registry.sync_projects([project])
        focus = _url('新增.md', '第二节')
        registry.update_focus('live', focus, [{**project, 'pages': ['home.md', '新增.md']}])
        before = registry.path.read_bytes()
        registry.sync_projects([project])
        self.assertEqual(registry.path.read_bytes(), before)

    def test_windows_supervisor_retries_crash_but_respects_shutdown(self):
        runtime.prepare_root(self.root)
        with patch.object(server, 'WINDOWS', True), patch.object(server.time, 'sleep') as delay, \
             patch.object(subprocess, 'run', side_effect=[subprocess.CompletedProcess([], 1),
                                                         subprocess.CompletedProcess([], 0)]) as run:
            server.supervise_windows(self.root, 9393)
            self.assertEqual(run.call_count, 2)
            delay.assert_called_once_with(1)

    def test_windows_login_failure_keeps_local_reading_available(self):
        with patch.object(auto, 'start_service', return_value={'url': 'http://127.0.0.1:9393/'}), \
             patch.object(auto, 'windows_login', side_effect=PermissionError('denied')):
            result = auto.start_windows(self.root)
            self.assertIn('not-configured', result['autostart'])
            self.assertIn('9393', result['url'])

    def test_windows_stop_and_disable(self):
        with patch.object(auto, 'windows_login') as login, patch.object(auto, 'stop_service') as stop:
            auto.stop_windows(self.root)
            login.assert_not_called()
            auto.stop_windows(self.root, remove=True)
            login.assert_called_once_with(self.root, remove=True)
            self.assertEqual(stop.call_count, 2)
