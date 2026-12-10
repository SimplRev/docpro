"""Native filesystem, process and desktop operations shared by both readers."""
from __future__ import annotations

from contextlib import contextmanager
import errno
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import time
import webbrowser

WINDOWS = os.name == 'nt'
HIDDEN = {'creationflags': subprocess.CREATE_NO_WINDOW} if WINDOWS else {}
BACKGROUND = HIDDEN if WINDOWS else {'start_new_session': True}


def is_link(path):
    if path.is_symlink():
        return True
    if WINDOWS:
        try:
            return getattr(path.lstat(), 'st_reparse_tag', None) == stat.IO_REPARSE_TAG_MOUNT_POINT
        except FileNotFoundError:
            pass
    return False


def safe_child(base, relative):
    base = Path(base).resolve()
    parts = relative.split('/')
    reserved = getattr(os.path, 'isreserved', lambda name: Path(name).is_reserved())
    if any(p in {'', '.', '..'} or '\\' in p or '\x00' in p or re.match(r'^[A-Za-z]:', p)
           or (WINDOWS and (':' in p or p.endswith(('.', ' ')) or reserved(p))) for p in parts):
        raise ValueError('文件路径无效')
    candidate = base.joinpath(*parts)
    if candidate.resolve() != candidate or not candidate.is_relative_to(base) or is_link(candidate):
        raise ValueError('文件越界或包含符号链接')
    return candidate


@contextmanager
def exclusive_lock(path, *, wait=True):
    """Both lock types are released on handle close, including abnormal process exit."""
    if is_link(path):
        raise ValueError('锁文件不能是符号链接')
    flags = os.O_CREAT | os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0)
    with os.fdopen(os.open(path, flags, 0o600), 'r+b', buffering=0) as lock:
        if is_link(path) or not os.path.samestat(os.fstat(lock.fileno()), path.stat()):
            raise ValueError('锁文件已被替换')
        if WINDOWS:
            import msvcrt
            # Lock the first byte even on an empty file. LK_LOCK has a fixed retry limit.
            while True:
                try:
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError as exc:
                    if exc.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                        raise
                    if not wait:
                        raise BlockingIOError('锁已被占用') from exc
                    time.sleep(.05)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
        yield


def cli_encoding():
    # Keep redirected output (including JSON and paths) independent of the ANSI code page.
    for stream in (sys.stdout, sys.stderr):
        if WINDOWS and hasattr(stream, 'reconfigure') and not stream.isatty():
            stream.reconfigure(encoding='utf-8')


def build_command(command):
    tool = Path(command[0])
    node = shutil.which('node')
    if not node:
        raise ValueError('未找到 Node.js，请安装 Node.js 和 npm')
    if tool.name in ('tsc', 'vite'):
        entry = {'tsc': 'typescript/bin/tsc', 'vite': 'vite/bin/vite.js'}[tool.name]
        return [node, str(tool.parents[1] / entry), *command[1:]]
    if command[0] == 'npm':
        npm = shutil.which('npm.cmd' if WINDOWS else 'npm')
        if not npm:
            raise ValueError('未找到 npm，请检查 Node.js 安装')
        # Standard Windows npm installations expose the CLI next to npm.cmd.
        cli = Path(npm).parent / 'node_modules/npm/bin/npm-cli.js'
        if WINDOWS and cli.is_file():
            return [node, str(cli), *command[1:]]
        return [npm, *command[1:]]
    return [node, *command[1:]] if command[0] == 'node' else command


def open_browser(url):
    try:
        if webbrowser.open(url):
            return
    except (OSError, webbrowser.Error):
        pass
    if sys.stderr:
        print('未找到可用浏览器，请手动打开 ' + url, file=sys.stderr)


def open_folder(directory):
    if sys.platform == 'win32':
        os.startfile(str(directory), 'explore')
        return
    opener = '/usr/bin/open' if sys.platform == 'darwin' else shutil.which('xdg-open')
    if not opener:
        raise ValueError('未找到 xdg-open，请在文件管理器中打开文档目录')
    subprocess.run([opener, str(directory)], check=True, timeout=10,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def find_typora():
    if sys.platform != 'win32':
        return shutil.which('typora') or shutil.which('Typora')
    import winreg
    # Use only the executable from the association. Never run a registry command string.
    app_path = r'Software\Microsoft\Windows\CurrentVersion\App Paths\Typora.exe'
    for hive, key in [(winreg.HKEY_CURRENT_USER, app_path), (winreg.HKEY_LOCAL_MACHINE, app_path),
                      (winreg.HKEY_CLASSES_ROOT, r'Typora.md\shell\open\command'),
                      (winreg.HKEY_CLASSES_ROOT, r'Applications\Typora.exe\shell\open\command')]:
        try:
            with winreg.OpenKey(hive, key) as handle:
                value = winreg.QueryValueEx(handle, '')[0]
        except OSError:
            continue
        match = re.match(r'^"?([^"]*?\\Typora\.exe)"?(?:\s|$)', os.path.expandvars(value), re.I)
        if match and Path(match[1]).is_absolute() and Path(match[1]).is_file():
            return match[1]
    for variable in ('ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'):
        if os.environ.get(variable):
            for folder in ('Typora', 'Programs/Typora'):
                exe = Path(os.environ[variable]) / folder / 'Typora.exe'
                if exe.is_file():
                    return str(exe)
    return shutil.which('Typora.exe')


def open_typora(directory, filename):
    args = [str(directory)] + ([str(filename)] if filename is not None else [])
    try:
        if sys.platform == 'darwin':
            subprocess.run(['/usr/bin/open', '-a', 'Typora', *args], check=True, timeout=10,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            executable = find_typora()
            if not executable:
                raise ValueError('未找到 Typora，请安装或将其加入 PATH 后重试')
            subprocess.Popen([executable, *args], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, **BACKGROUND)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError('无法打开 Typora，请检查是否已安装且可以启动') from exc
