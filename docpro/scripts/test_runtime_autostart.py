"""LaunchAgent lifecycle with fake launchctl and a project-local temporary HOME."""
from contextlib import ExitStack
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import runtime_autostart as auto


class AutostartTests(unittest.TestCase):
    def setUp(self):
        work = Path(__file__).resolve().parent.parent / '.work'
        work.mkdir(exist_ok=True)
        self.workspace = Path(tempfile.mkdtemp(prefix='launchagent-test-', dir=work))
        self.addCleanup(shutil.rmtree, self.workspace)
        self.root = self.workspace / '.docpro'
        self.root.mkdir()
        self.path = self.workspace / 'Library/LaunchAgents/io.cfushn.docpro.plist'
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.object(auto, 'agent_path', return_value=self.path))
        self.stack.enter_context(patch.object(auto, 'stable_python', return_value='/opt/homebrew/bin/python3'))
        self.stack.enter_context(patch.object(auto, 'backend_version', return_value='current'))
        self.stack.enter_context(patch.object(auto.os, 'getuid', return_value=501, create=True))
        self.loaded = False
        self.status = None
        self.calls = []
        self.job_path = self.path
        self.stack.enter_context(patch.object(auto.subprocess, 'run', side_effect=self.launch))
        self.stack.enter_context(patch.object(auto, 'service_status', side_effect=lambda _: self.status))
        self.stop = self.stack.enter_context(patch.object(auto, 'stop_service', side_effect=self.stop_old))

    def stop_old(self, root):
        self.assertEqual(root, self.root)
        self.status = None

    def healthy(self, port=9393, version='current'):
        return {'url': f'http://127.0.0.1:{port}/', 'preferredPort': 9393, 'backendVersion': version, 'pid': 111}

    def launch(self, command, **kwargs):
        self.assertEqual(command[0], '/bin/launchctl')
        self.calls.append(command[1:])
        action = command[1]
        if action == 'print':
            return subprocess.CompletedProcess(command, 0 if self.loaded else 113,
                'path = ' + str(self.job_path) if self.loaded else '', '')
        if action == 'bootout':
            self.loaded = False
            self.status = None
        if action == 'bootstrap':
            self.loaded = True
            self.status = self.healthy()
        return subprocess.CompletedProcess(command, 0, '', '')

    def test_install_runs_prebuilt_service_without_skill_or_node_at_login(self):
        status = auto.start_autostart(self.root)
        self.assertEqual(status['url'], 'http://127.0.0.1:9393/')
        config = plistlib.loads(self.path.read_bytes())
        self.assertEqual(config['ProgramArguments'], ['/opt/homebrew/bin/python3', '-B',
            str(self.root / 'service/preview_server.py'), '--cache', str(self.root), '--port', '9393'])
        self.assertTrue(config['RunAtLoad'])
        self.assertTrue(config['KeepAlive'])
        self.assertEqual(config['WorkingDirectory'], str(self.root))
        self.assertEqual([call[0] for call in self.calls], ['print', 'enable', 'bootstrap'])

    def test_healthy_repeated_start_is_noop_including_random_fallback_port(self):
        auto.start_autostart(self.root)
        before = self.path.stat().st_mtime_ns
        self.calls.clear()
        self.stop.reset_mock()
        self.status = self.healthy(port=51234)
        self.assertEqual(auto.start_autostart(self.root)['url'], 'http://127.0.0.1:51234/')
        self.assertEqual([call[0] for call in self.calls], ['print'])
        self.stop.assert_not_called()
        self.assertEqual(self.path.stat().st_mtime_ns, before)

    def test_backend_upgrade_reloads_only_own_job(self):
        auto.start_autostart(self.root)
        self.status = self.healthy(version='previous')
        self.calls.clear()
        auto.start_autostart(self.root)
        self.assertEqual([call[0] for call in self.calls], ['print', 'bootout', 'enable', 'bootstrap'])
        self.assertEqual(self.calls[1], ['bootout', auto.service_target()])

    def test_manual_service_is_stopped_before_launchd_takes_over(self):
        self.status = {'url': 'http://127.0.0.1:57321/', 'backendVersion': 'old', 'pid': 999}
        auto.start_autostart(self.root)
        self.stop.assert_called_once_with(self.root)
        self.assertTrue(self.loaded)

    def test_stop_keeps_plist_for_next_login_disable_removes_only_plist(self):
        auto.start_autostart(self.root)
        data = self.root / 'register.json'
        data.write_text('retained')
        self.calls.clear()
        auto.stop_autostart(self.root)
        self.assertFalse(self.loaded)
        self.assertTrue(self.path.exists())
        self.assertEqual([call[0] for call in self.calls], ['print', 'bootout'])
        self.calls.clear()
        auto.stop_autostart(self.root, remove=True)
        self.assertFalse(self.path.exists())
        self.assertEqual(data.read_text(encoding='utf-8'), 'retained')
        self.assertEqual([call[0] for call in self.calls], ['print'])

    def test_foreign_plist_is_not_replaced_or_unloaded(self):
        self.path.parent.mkdir(parents=True)
        original = plistlib.dumps({'Label': auto.LABEL, 'ProgramArguments': ['/unrelated/service']})
        self.path.write_bytes(original)
        for action in [auto.start_autostart, auto.stop_autostart]:
            with self.assertRaisesRegex(ValueError, '不属于'):
                action(self.root)
        self.assertEqual(self.path.read_bytes(), original)
        self.assertEqual(self.calls, [])
        self.stop.assert_not_called()

    def test_foreign_loaded_job_is_not_stopped_even_without_plist(self):
        self.loaded = True
        self.job_path = self.workspace / 'unrelated.plist'
        for action in [auto.start_autostart, auto.stop_autostart]:
            with self.assertRaisesRegex(ValueError, '其他文件'):
                action(self.root)
        self.assertEqual([call[0] for call in self.calls], ['print', 'print'])
        self.stop.assert_not_called()
        self.assertFalse(self.path.exists())

    def test_bootstrap_error_is_reported_and_keeps_valid_plist(self):
        with patch.object(auto, 'launchctl', side_effect=[subprocess.CompletedProcess([], 113, '', ''),
                                                       subprocess.CompletedProcess([], 0, '', ''), RuntimeError('fixture failure')]):
            with self.assertRaisesRegex(RuntimeError, 'fixture failure'):
                auto.start_autostart(self.root)
        self.assertTrue(self.path.is_file())


class PythonPathTests(unittest.TestCase):
    def test_preserves_stable_symlink_instead_of_cellar_location(self):
        with patch.object(auto.shutil, 'which', return_value='/opt/homebrew/bin/python3'), \
                patch.object(auto.os.path, 'samefile', return_value=True):
            self.assertEqual(auto.stable_python(), auto.os.path.abspath('/opt/homebrew/bin/python3'))

    def test_does_not_choose_another_environment_python(self):
        with patch.object(auto.shutil, 'which', return_value='/other/python3'), \
                patch.object(auto.os.path, 'samefile', return_value=False):
            self.assertEqual(auto.stable_python(), auto.os.path.abspath(auto.sys.executable))


if __name__ == '__main__':
    unittest.main()
