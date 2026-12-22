"""Read-only checkpoints for a stable, explicitly scoped local copy."""
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
import stat


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fingerprint(value):
    return digest(json.dumps(value, sort_keys=True, allow_nan=False).encode())


def regular(root, name):
    path = root / name
    if (not name or Path(name).is_absolute() or '..' in Path(name).parts
            or Path(name).as_posix() != name or path.resolve(strict=True) != path):
        raise ValueError('非法路径')
    info = path.stat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError('非独立普通文件')
    return path.read_bytes()


def checkpoint(root, scope, previous=None, pending=False):
    # The operator supplies the grant separately from every project index.
    grants = scope['files']
    pending = pending or bool(scope.get('pending'))
    if not isinstance(grants, dict) or not grants or not scope['context']:
        raise ValueError('缺少授权或适用条件')
    versions = {}
    for name, role in grants.items():
        if role not in ('source', 'locked', 'edit', 'generated'):
            raise ValueError('未知角色')
        versions[name] = digest(regular(root, name))
    graph = {name: set() for name in grants}
    gaps = 0
    for edge in scope.get('relations', []):
        if not isinstance(edge, list) or len(edge) != 4:
            gaps += 1
            continue
        a, kind, b, source = edge
        if (kind not in ('依据', '示例', '取代', '适用', '已验证', '引用')
                or a not in grants or b not in grants or source not in grants):
            gaps += 1
            continue
        graph[a].add(b)
        graph[b].add(a)
    seeds = set(scope['seeds'])
    if not seeds or not seeds <= grants.keys():
        raise ValueError('未授权起点')
    todo = list(seeds)
    while todo:
        for target in graph[todo.pop()] - seeds:
            seeds.add(target)
            todo.append(target)
    key = fingerprint([1, scope, versions])
    return dict(fingerprint=key, versions=versions, related=sorted(seeds),
                unmatched=sorted(grants.keys() - seeds), unknown=gaps,
                review=pending or bool(gaps) or key != previous)


def external_json(root, filename):
    filename = filename.absolute()
    if filename.is_relative_to(root):
        raise ValueError('请使用项目外的独立批准清单')
    return json.loads(regular(filename.parent, filename.name).decode('utf-8'))


def check_inputs(root, approved):
    """Check references by name only. A reference never grants a read."""
    for name in ('docpro.config.json', '.docpro/index.json'):
        if name not in approved:
            raise ValueError('构建缺配置或主题索引')
    config = json.loads(regular(root, 'docpro.config.json'))
    index = json.loads(regular(root, '.docpro/index.json'))
    required = [config['home'], *config['publish']['sources']]
    required.extend(n for n in config['documents'] if n.endswith('.md'))
    required.extend('public/' + n if n.startswith('brand/') else n for n in config['publish']['assets'])
    if any(name not in approved for name in required):
        raise ValueError('配置中的正文或公开附件未列入清单，请核实授权与文件名')
    for topic in index['topics']:
        refs = [topic['primary']]
        for key in ('related', 'sources', 'supplements'):
            refs.extend(topic.get(key, []))
        if any(ref.split('#')[0] not in approved for ref in refs):
            raise ValueError('主题索引引用清单外材料，请核实依赖或单独准备构建索引，勿扩大授权')


def manifest(root, names):
    if not isinstance(names, list) or not names or len(set(names)) != len(names):
        raise ValueError('请提供逐项核准且无重复的相对路径数组')
    return {name: digest(regular(root, name)) for name in names}


def check_delivery(root, approved):
    """Require a fresh, isolated export input matching an external allowlist."""
    if not isinstance(approved, dict) or not approved:
        raise ValueError('缺少交付范围')
    seen = set()

    def visit(directory):
        for entry in directory.iterdir():
            if entry.is_symlink():
                raise ValueError('交付中有链接')
            if entry.is_dir():
                visit(entry)
                continue
            name = entry.relative_to(root).as_posix()
            if name not in approved or digest(regular(root, name)) != approved[name]:
                raise ValueError('交付文件未获准或版本已变化')
            seen.add(name)

    visit(root)
    if seen != approved.keys():
        raise ValueError('交付文件缺失')
    if 'docpro.config.json' in approved or '.docpro/index.json' in approved:
        check_inputs(root, approved)
    return dict(count=len(seen), fingerprint=fingerprint(approved))


def check_plan(root, status, change, version):
    """Validate the official status output against the operator's intended root."""
    planning = status['planningHome']
    action = status['actionContext']
    changes = root / 'openspec/changes'
    if not (sys.platform in ('darwin', 'linux') and version == '1.4.1'
            and re.fullmatch('[a-z0-9]+(?:-[a-z0-9]+)*', change) and change != 'archive'
            and status['changeName'] == change and status['schemaName'] == 'spec-driven'
            and status['isComplete'] is True
            and planning['kind'] == 'repo' and planning['root'] == str(root)
            and planning['changesDir'] == str(changes)
            and status['changeRoot'] == str(changes / change)
            and (changes / change).is_dir()
            and action['mode'] == 'repo-local' and action['sourceOfTruth'] == 'repo'
            and action['allowedEditRoots'] == [str(root)]
            and action['linkedContext'] == [] and action['requiresAffectedAreaSelection'] is False):
        raise ValueError('版本、变更或规划范围不符')


def snapshot(root):
    """Include active changes, archive, configuration, empty dirs and all specs."""
    base = root / 'openspec'
    if base.resolve(strict=True) != base or not base.is_dir():
        raise ValueError('规划根无效')
    files = {}

    def visit(directory):
        for entry in directory.iterdir():
            if entry.is_symlink():
                raise ValueError('规划中有链接')
            name = entry.relative_to(root).as_posix()
            if entry.is_dir():
                files[name + '/'] = None
                visit(entry)
            else:
                files[name] = digest(regular(root, name))

    visit(base)
    if 'openspec/config.yaml' not in files:
        raise ValueError('只支持标准本地配置')
    return dict(files=files, fingerprint=fingerprint(files))


def main():
    parser = argparse.ArgumentParser(description='只读比较独占副本，不执行归档或写回')
    sub = parser.add_subparsers(dest='command', required=True)
    review = sub.add_parser('review')
    review.add_argument('root', type=Path)
    review.add_argument('scope', type=Path, help='维护者在项目外核准的文件与关系 JSON')
    review.add_argument('--previous')
    review.add_argument('--pending', action='store_true')
    listing = sub.add_parser('manifest', help='只散列外部 JSON 数组逐项指定的文件，输出候选清单')
    listing.add_argument('root', type=Path)
    listing.add_argument('selection', type=Path)
    delivery = sub.add_parser('check-copy', help='核对独占候选目录，禁止额外文件或漂移')
    delivery.add_argument('root', type=Path)
    delivery.add_argument('allowlist', type=Path, help='外部批准的相对路径到 SHA-256 对照表')
    specs = sub.add_parser('specs', help='仅用于获准读取整个 openspec 的独占副本')
    specs.add_argument('root', type=Path)
    specs.add_argument('--expect', help='经独立复核的完整目录指纹')
    specs.add_argument('--before', nargs=3, metavar=('ID', 'VERSION', 'STATUS'),
                       help='归档前核对变更、官方版本和新取的 status JSON')
    args = parser.parse_args()
    try:
        root = args.root.absolute()
        if '..' in root.parts or any('..' in value.parts for value in vars(args).values()
                                    if isinstance(value, Path)):
            parser.error('路径含 ..，请从实际目录运行 pwd -P 并用不含 .. 的物理绝对路径')
        if root.resolve(strict=True) != root:
            raise ValueError()
        if args.command == 'manifest':
            result = manifest(root, external_json(root, args.selection))
        elif args.command == 'check-copy':
            result = check_delivery(root, external_json(root, args.allowlist))
        elif args.command == 'review':
            result = checkpoint(root, external_json(root, args.scope),
                                args.previous, args.pending)
        else:
            if args.before:
                change, version, filename = args.before
                check_plan(root, json.loads(Path(filename).read_text('utf-8')), change, version)
            result = snapshot(root)
            if args.expect is not None and args.expect != result['fingerprint']:
                parser.error('版本或范围不符，停止操作，隔离差异后重新核对')
    except ValueError as error:
        if type(error) is ValueError and str(error).startswith(('主题索引', '配置中的', '构建缺', '请提供', '交付', '非法路径', '非独立')):
            parser.error(str(error))
        parser.error('数据格式、规划或范围不符，请核对 JSON 与授权')
    except (AttributeError, OSError, KeyError, TypeError, RecursionError):
        parser.error('核对未完成，请检查独占目录、文件授权与格式')
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))


if __name__ == '__main__':
    main()
