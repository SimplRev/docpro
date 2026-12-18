"""Build a verified static reader without touching the project or shared service."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from native_platform import is_link


def publish_new(site, destination):
    # Ordinary POSIX rename silently replaces a competing empty directory.
    if os.name == 'nt':
        site.rename(destination)
        return
    libc = ctypes.CDLL(None, use_errno=True)
    source, target = os.fsencode(site), os.fsencode(destination)
    if sys.platform == 'darwin':
        result = libc.renamex_np(source, target, 4)  # RENAME_EXCL
    elif sys.platform.startswith('linux') and hasattr(libc, 'renameat2'):
        result = libc.renameat2(-100, source, -100, target, 1)  # AT_FDCWD, RENAME_NOREPLACE
    else:
        raise ValueError('系统不支持安全发布，请使用支持排他改名的系统。')
    if result:
        code = ctypes.get_errno()
        raise OSError(code, '无法独占新目录，请换一个未使用的位置。' + os.strerror(code), str(destination))


def existing_modules(reader):
    local = reader / 'node_modules'
    if local.is_dir():
        return local.resolve()
    deps = Path.home() / '.docpro/.docpro/runtime/deps'
    stamp = deps / 'installed.sha256'
    digest = hashlib.sha256()
    for name in ('package-lock.json', 'package.json'):
        digest.update((reader / name).read_bytes().replace(b'\r\n', b'\n'))
    if (deps / 'node_modules').is_dir() and stamp.is_file() and stamp.read_text('ascii') == digest.hexdigest():
        return (deps / 'node_modules').resolve()
    raise ValueError('缺少匹配的阅读器依赖，请准备 assets/reader/node_modules 或对应版本的本机阅读器缓存。')


def export_site(reader, project, destination, allowlist=None):
    # Only for a stable, isolated source. Never treat a project file as a grant.
    if allowlist is not None:
        from steward import check_delivery, external_json
        if (project.absolute() != project.resolve(strict=True)
                or allowlist.resolve(strict=True).is_relative_to(project.resolve())):
            raise ValueError('请使用独占的工程副本与独立批准清单。')
        approved = external_json(project.resolve(), allowlist)
        check_delivery(project.resolve(), approved)
    project = project.resolve(strict=True)
    for name in ('docpro.config.json', '.docpro/index.json'):
        path = project / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f'请指定文档根，并检查 {name} 存在且未经过链接。')
    if not destination.parent.is_dir():
        raise ValueError('请先创建交付位置的父目录。')
    if is_link(destination) or destination.exists():
        raise ValueError('目标已存在，请指定一个尚不存在的新目录。')
    destination = destination.parent.resolve() / destination.name
    modules = existing_modules(reader)
    if modules.is_relative_to(project) or reader.is_relative_to(project):
        raise ValueError('请使用文档工程之外的可信阅读器及依赖。')
    for root in (project, reader.parents[1], modules):
        if (destination.is_relative_to(root) or root.is_relative_to(destination)
                or any(parent.samefile(root) for parent in destination.parents)):
            raise ValueError('请在工程、工具及依赖之外选择交付位置。')
    if not shutil.which('node') or not (modules / 'vite/bin/vite.js').is_file():
        raise ValueError('请检查 Node.js 和随阅读器提供的 Vite 依赖。')
    with tempfile.TemporaryDirectory(prefix='.docpro-export-', dir=destination.parent) as tmp:
        work = Path(tmp)
        for name in ('src', 'scripts'):
            shutil.copytree(reader / name, work / name)
        for name in ('index.html', 'vite.config.ts', 'package.json', 'tsconfig.json', 'THIRD_PARTY_NOTICES.md'):
            shutil.copyfile(reader / name, work / name)
        run = subprocess.run(['node', 'scripts/export-site.mjs', str(project), str(modules)],
                             cwd=work, capture_output=True, encoding='utf-8', errors='replace')
        if run.returncode:
            raise ValueError('导出失败，请核对工程、Node.js 版本和阅读器依赖。\n' + run.stderr.strip())
        summary = json.loads((work / 'summary.json').read_text('utf-8'))
        if allowlist is not None:
            if external_json(project.resolve(), allowlist) != approved:
                raise ValueError('交付范围已变化，请重新核对。')
            check_delivery(project, approved)
        publish_new(work / 'dist', destination)
    print(f"已验收 {summary['pages']} 篇文档、{summary['assets']} 个资源、{summary['publicFiles']} 个文件。"
          f"请交付整个目录 {destination}，入口为 index.html。")
    for warning in summary['warnings']:
        print('提示：', warning, file=sys.stderr)
