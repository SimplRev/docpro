"""Per-user login management. Only serve existing builds at login."""
from __future__ import annotations

import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile
import time

from preview_server import backend_version, service_status, start_service, stop_service

LABEL = 'io.cfushn.docpro'
DEFAULT_PORT = 9393


def agent_path():
    return Path.home() / 'Library/LaunchAgents' / (LABEL + '.plist')


def stable_python():
    # Preserve the package manager's stable symlink, not a Cellar version directory.
    candidate = shutil.which('python3')
    if candidate and os.path.samefile(candidate, sys.executable):
        return os.path.abspath(candidate)
    return os.path.abspath(sys.executable)


def agent_config(root):
    return {'Label': LABEL,
            'ProgramArguments': [stable_python(), '-B', str(root / 'service/preview_server.py'),
                                 '--cache', str(root), '--port', str(DEFAULT_PORT)],
            'WorkingDirectory': str(root), 'RunAtLoad': True, 'KeepAlive': True, 'ThrottleInterval': 5,
            'StandardOutPath': str(root / 'logs/server.log'), 'StandardErrorPath': str(root / 'logs/server.log')}


def launchctl(*arguments, check=True):
    result = subprocess.run(['/bin/launchctl', *arguments], capture_output=True, text=True, timeout=15)
    if check and result.returncode:
        raise RuntimeError('docpro 登录项操作失败：' + (result.stderr.strip() or result.stdout.strip()))
    return result


def service_target():
    return f'gui/{os.getuid()}/{LABEL}'


def existing_agent(root):
    path = agent_path()
    if not path.exists():
        return None
    if path.is_symlink():
        raise ValueError('docpro 登录项是符号链接，未覆盖')
    value = plistlib.loads(path.read_bytes())
    args = value.get('ProgramArguments', [])
    if (value.get('Label') != LABEL or len(args) < 5 or args[1:5] !=
            ['-B', str(root / 'service/preview_server.py'), '--cache', str(root)]):
        raise ValueError('同名登录项不属于当前 docpro 服务，未修改')
    return value


def agent_loaded():
    result = launchctl('print', service_target(), check=False)
    if result.returncode:
        return False
    # The label alone is insufficient: do not unload a job loaded from another file.
    if not any(line.strip() == 'path = ' + str(agent_path()) for line in result.stdout.splitlines()):
        raise ValueError('同名 launchd 任务来自其他文件，未停止')
    return True


def write_agent(value):
    path = agent_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix='.' + LABEL, dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as output:
            plistlib.dump(value, output)
        os.chmod(temporary, 0o644)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def stop_autostart(root, remove=False):
    existing_agent(root)
    if agent_loaded():
        launchctl('bootout', service_target())
    # Gracefully stop an earlier, manually launched copy if there is one.
    stop_service(root)
    if remove and agent_path().exists():
        agent_path().unlink()


def start_autostart(root):
    root = Path(root).resolve()
    desired = agent_config(root)
    installed = existing_agent(root)
    loaded = agent_loaded()
    status = service_status(root)
    version = backend_version(root / 'service/preview_server.py')
    if (loaded and installed == desired and status and status.get('backendVersion') == version
            and status.get('preferredPort') == DEFAULT_PORT):
        return status
    if loaded:
        launchctl('bootout', service_target())
    stop_service(root)
    if installed != desired:
        write_agent(desired)
    launchctl('enable', service_target())
    launchctl('bootstrap', f'gui/{os.getuid()}', str(agent_path()))
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        status = service_status(root)
        if status and status.get('backendVersion') == version and status.get('preferredPort') == DEFAULT_PORT:
            return status
        time.sleep(.1)
    raise RuntimeError('docpro 登录项已安装，但服务未就绪；请检查 ~/.docpro/.docpro/runtime/logs/server.log')


RUN_KEY = r'Software\Microsoft\Windows\CurrentVersion\Run'
RUN_NAME = 'Docpro'


def windows_command(root, pythonw):
    return subprocess.list2cmdline([str(pythonw), '-B', str(root / 'service/preview_server.py'),
                                    '--cache', str(root), '--port', str(DEFAULT_PORT), '--supervise'])


def owns_windows_command(root, command):
    suffix = windows_command(root, 'pythonw.exe')[len('pythonw.exe'):]
    if not isinstance(command, str) or not command.endswith(suffix):
        return False
    executable = Path(command[:-len(suffix)].strip('"'))
    return (executable.is_absolute() and executable.name.lower() == 'pythonw.exe'
            and windows_command(root, executable) == command)


def windows_login(root, *, remove=False):
    import winreg
    pythonw = Path(sys.executable).with_name('pythonw.exe')
    desired = windows_command(root, pythonw)
    if not remove and (not pythonw.is_file() or len(desired) > 260):
        raise RuntimeError('未找到 pythonw.exe 或登录命令过长')
    access = winreg.KEY_QUERY_VALUE | winreg.KEY_SET_VALUE
    try:
        key = (winreg.OpenKey if remove else winreg.CreateKeyEx)(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, access)
    except FileNotFoundError:
        if remove:
            return
        raise
    with key:
        try:
            current, kind = winreg.QueryValueEx(key, RUN_NAME)
        except FileNotFoundError:
            current = None
        else:
            if kind != winreg.REG_SZ or not owns_windows_command(root, current):
                raise ValueError('同名 Windows 登录项不属于当前 Docpro，未修改')
        if remove:
            if current is not None:
                winreg.DeleteValue(key, RUN_NAME)
        elif current != desired:
            winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, desired)


def start_windows(root):
    runtime = start_service(root, port=DEFAULT_PORT, supervise=True)
    try:
        windows_login(root)
    except (OSError, RuntimeError, ValueError) as error:
        return {**runtime, 'autostart': 'not-configured: ' + str(error)}
    return runtime


def stop_windows(root, remove=False):
    if remove:
        windows_login(root, remove=True)
    stop_service(root)
