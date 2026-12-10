#!/usr/bin/env python3
"""Build and launch the skill-local shared reader pilot."""
from __future__ import annotations

import argparse
from datetime import datetime
import hashlib
from contextlib import contextmanager
from native_platform import cli_encoding, HIDDEN, build_command, exclusive_lock, is_link, open_browser, safe_child
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
from docpro import SKILL, READER, TEMPLATES, copy_tree, read_json, write_json

PREVIEW = SKILL / '.preview'
TYPES = {'software': '软件工程', 'operations': '运维', 'research': '科研', 'general': '其他 · 通用'}
MARKER = 'cfushn_docpro generated preview v1'


def entries():
    result = []
    for kind, label in TYPES.items():
        result.append({'id': 'template-' + kind, 'type': kind, 'title': label + '模板',
                       'source': TEMPLATES / kind, 'template': True})
        for config in sorted((SKILL / 'references/examples' / kind).glob('*/docpro.config.json')):
            result.append({'id': 'example-' + kind + '-' + config.parent.name, 'type': kind,
                           'title': read_json(config)['project']['title'],
                           'source': config.parent, 'template': False})
    return result


def prepare_cache():
    marker = PREVIEW / '.managed'
    if is_link(PREVIEW) or (PREVIEW.exists() and any(PREVIEW.iterdir()) and
                               (is_link(marker) or not marker.is_file() or marker.read_text(encoding='utf-8') != MARKER)):
        raise ValueError('预览目录不是本工具生成的缓存，已停止写入：' + str(PREVIEW))
    PREVIEW.mkdir(exist_ok=True)
    marker.write_text(MARKER, encoding='ascii')
    for name in ['work', 'sites', 'logs', 'deps', 'projects', 'shared', '.docpro']:
        folder = PREVIEW / name
        if is_link(folder):
            raise ValueError('预览缓存子目录不能是符号链接：' + str(folder))
        folder.mkdir(exist_ok=True)


def run(command, cwd, log):
    with log.open('w') as output:
        completed = subprocess.run(build_command(command), cwd=cwd, stdout=output, stderr=subprocess.STDOUT, **HIDDEN)
    if completed.returncode:
        raise RuntimeError(f'{" ".join(command)} 失败；日志：{log}\n' + '\n'.join(log.read_text(encoding='utf-8', errors='replace').splitlines()[-16:]))


def reader_bytes(filename):
    """Git checkouts can use CRLF or LF for the same frontend release."""
    data = filename.read_bytes()
    if filename.suffix in {'.json', '.mjs', '.ts', '.css', '.html', '.md', '.svg'} or filename.name == '.gitignore':
        return data.replace(b'\r\n', b'\n')
    return data


def dependencies(cache=None):
    cache = cache or PREVIEW
    deps = cache / 'deps'
    checksum = hashlib.sha256(reader_bytes(READER / 'package-lock.json') +
                              reader_bytes(READER / 'package.json')).hexdigest()
    stamp = deps / 'installed.sha256'
    tools = ('vite/bin/vite.js', 'typescript/bin/tsc')
    if (stamp.is_file() and stamp.read_text(encoding='ascii') == checksum
            and all((deps / 'node_modules' / entry).is_file() for entry in tools)):
        return deps / 'node_modules'
    for name in ['package.json', 'package-lock.json']:
        shutil.copy2(READER / name, deps / name)
    # npm ci runs in the shared cache, not the skill folder. Resolve the vendored
    # dependency there too; npm verifies the archive against package-lock.json.
    archive = Path(read_json(READER / 'package.json')['dependencies']['@tabler/icons'].removeprefix('file:'))
    (deps / archive).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(READER / archive, deps / archive)
    print('准备共享前端依赖（首次需要安装，后续复用）…', flush=True)
    run(['npm', 'ci', '--prefer-offline', '--ignore-scripts', '--no-audit', '--no-fund'],
        deps, cache / 'logs/install.log')
    stamp.write_text(checksum, encoding='ascii')
    return deps / 'node_modules'


def assemble(entry, target):
    """Preview current reader edits without changing their source."""
    copy_tree(READER, target)
    copy_tree(entry['source'], target, exclude={'index.html'})
    config = read_json(target / 'docpro.config.json')
    config['project']['id'] = 'docpro-preview-' + entry['id']
    if entry['template']:
        config['project']['title'] = entry['title']
        brand = target / 'public/brand'
        brand.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SKILL / 'assets/brand/logo.svg', brand / 'logo.svg')
    for directory in ['content', '.docpro']:
        for filename in (target / directory).rglob('*.md'):
            text = filename.read_text(encoding='utf-8')
            if '{{PROJECT_TITLE}}' in text:
                filename.write_text(text.replace('{{PROJECT_TITLE}}', config['project']['title']), encoding='utf-8')
    write_json(target / 'docpro.config.json', config)
    (target / 'sources').mkdir(exist_ok=True)


@contextmanager
def build_lock(cache=None):
    filename = (cache or PREVIEW) / 'build.lock'
    with exclusive_lock(filename):
        yield


def fingerprint(directory):
    result = hashlib.sha256()
    ignored = {'node_modules', 'dist', '__pycache__', '.git', '.preview', '.validation', '.work'}
    for parent, dirs, names in os.walk(directory):
        dirs[:] = sorted(d for d in dirs if d not in ignored)
        for name in sorted(names):
            if name in {'.DS_Store', 'baseline.json'} or name.endswith('.pyc'):
                continue
            filename = Path(parent) / name
            if is_link(filename):
                raise ValueError('源码包含符号链接：' + str(filename))
            result.update(filename.relative_to(directory).as_posix().encode())
            result.update(reader_bytes(filename) if directory == READER else filename.read_bytes())
    return result.hexdigest()


def fresh_work(name, cache=None):
    target = (cache or PREVIEW) / 'work' / name
    if is_link(target):
        raise ValueError('预览工作目录不能是符号链接：' + str(target))
    if target.exists():
        shutil.rmtree(target)
    target.mkdir()
    return target


def build_reader(cache, modules):
    """One generated frontend per source version, shared by both isolated runtimes."""
    reader_hash = fingerprint(READER)
    # Node resolves packages in the parent. No symlink privileges are needed.
    # Keep earlier helpers readable while the next version is being built.
    reader_work = safe_child(modules.parent, 'reader-' + reader_hash)
    if not (reader_work / '.complete').is_file():
        reader_work.mkdir(exist_ok=True)
        copy_tree(READER, reader_work)
        (reader_work / '.complete').write_text(reader_hash, encoding='ascii')
    shared = safe_child(cache, 'shared/' + reader_hash)
    if not (shared / 'index.html').is_file() or not (shared / '.complete').is_file():
        print('编译共享阅读器（本轮仅一次）…', flush=True)
        run([str(modules / '.bin/tsc'), '--noEmit'], reader_work, cache / 'logs/typecheck.log')
        run([str(modules / '.bin/vite'), 'build', '--mode', 'shared', '--base', '/_reader/' + reader_hash + '/', '--outDir', str(shared)],
            reader_work, cache / 'logs/shared-reader.log')
        (shared / '.complete').write_text(reader_hash, encoding='ascii')
    return reader_hash, reader_work, shared


def retire_gallery():
    output = SKILL / 'index.html'
    if is_link(output) or (output.exists() and MARKER not in output.read_text(encoding='utf-8')):
        raise ValueError('保留现有非生成入口：' + str(output))
    if output.exists():
        shutil.move(str(output), PREVIEW / 'retired-gallery.html')


def build_all(only=None):
    from preview_registry import Registry
    from preview_server import atomic_json
    prepare_cache()
    with build_lock():
        items = entries()
        state_file = PREVIEW / 'pilot-build.json'
        state = read_json(state_file) if state_file.exists() else {}
        previous = state.get('projects', {})
        modules = dependencies()
        reader_hash, reader_work, shared = build_reader(PREVIEW, modules)
        projects, hashes = [], {}
        for item in items:
            key = item['id']
            source_hash = hashlib.sha256((fingerprint(item['source']) + reader_hash + item['title']).encode()).hexdigest()
            old = previous.get(key)
            reuse = old and (old.get('fingerprint') == source_hash or (only and item['type'] != only))
            if reuse and (PREVIEW / old['dataDir'] / 'content.js').is_file():
                old['readingId'] = 'docpro-preview-' + key
                projects.append(old)
                hashes[key] = old
                continue
            print('打包内容：' + item['title'], flush=True)
            target = fresh_work(key)
            assemble(item, target)
            output = PREVIEW / 'projects' / key / source_hash
            run(['node', str(reader_work / 'scripts/build-content.mjs'), '--project-root', str(target),
                 '--output-dir', str(output)], reader_work, PREVIEW / 'logs' / (key + '.log'))
            text = (output / 'content.js').read_text(encoding='utf-8')
            payload = json.loads(text.removeprefix('window.DOCPRO_CONTENT=').strip().removesuffix(';'))
            project = {**item, 'source': str(item['source'].resolve()), 'dataDir': output.relative_to(PREVIEW).as_posix(),
                       'readingId': payload['config']['project']['id'],
                       'home': payload['config']['home'], 'pages': [p['id'] for p in payload['pages']],
                       'fingerprint': source_hash}
            projects.append(project)
            hashes[key] = project
            shutil.rmtree(target)
        Registry(PREVIEW / '.docpro/register.json').sync(projects)
        atomic_json(PREVIEW / 'projects.json', {'schemaVersion': 1, 'sharedDir': shared.relative_to(PREVIEW).as_posix(), 'projects': projects})
        atomic_json(state_file, {'reader': reader_hash, 'projects': hashes,
                                'builtAt': datetime.now().astimezone().isoformat(timespec='seconds')})
        retire_gallery()
        print(f'准备完成：1 份阅读器，{len(projects)} 个项目内容包。', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', nargs='?', choices=['build', 'start', 'stop', 'status'], default='build')
    parser.add_argument('--only', choices=list(TYPES), help='只重建某一类模板及其案例；其他预览保留')
    parser.add_argument('--no-open', action='store_true', help='启动后仅输出地址，不打开浏览器')
    args = parser.parse_args()
    try:
        from preview_server import start_service, stop_service, service_status
        if args.action == 'stop':
            stop_service(PREVIEW)
        elif args.action == 'status':
            status = service_status(PREVIEW)
            print(status['url'] if status else '预览服务未运行。')
        else:
            build_all(args.only)
            if args.action == 'start':
                runtime = start_service(PREVIEW)
                print('docpro 预览：' + runtime['url'])
                print('停止：python3 scripts/preview.py stop')
                if not args.no_open:
                    open_browser(runtime['url'])
        return 0
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == '__main__':
    cli_encoding()
    raise SystemExit(main())
