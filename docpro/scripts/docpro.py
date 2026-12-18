#!/usr/bin/env python3
"""新建、维护文档工程，或导出完整离线阅读目录。"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import shutil
import sys
import uuid

if __name__ == '__main__':
    sys.dont_write_bytecode = True

from native_platform import cli_encoding, is_link

SKILL = Path(__file__).resolve().parent.parent
READER = SKILL / 'assets/reader'
TEMPLATES = SKILL / 'assets/templates'
EXAMPLES = {'meiruier': SKILL / 'references/examples/software/meiruier'}
IGNORED = {'node_modules', 'dist', '__pycache__', '.git', '.work', 'work', '.DS_Store'}
USER_EDIT_NOTE = '可以直接编辑正文；目录名、文件名和导航顺序尽量保持不变，确需调整时请 Agent 同步配置和相关链接。'
PROJECT_MEMORY_NOTE = (
    '**项目记忆**：用户要求记住的项目约定、已确认的决定和交接事项，优先写入暗线 `{path}/` 的对应主题，'
    '不写入 Agent 私有全局记忆。新增主题时更新 `{path}/index.json`，接手时先查该索引。'
    '仅在项目没有暗线时才沿用 Agent 默认记忆方式；暗线写入失败时告知用户，不改存私有记忆。'
)


def read_json(filename: Path):
    return json.loads(filename.read_text(encoding='utf-8'))


def write_json(filename: Path, value):
    filename.parent.mkdir(parents=True, exist_ok=True)
    filename.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def copy_tree(source: Path, target: Path, exclude=()):
    for item in sorted(source.iterdir()):
        if item.name in IGNORED or item.name in exclude or item.name == 'baseline.json' or item.name == 'content.js' or item.name == 'licenses':
            continue
        if is_link(item):
            raise ValueError(f'资源不得包含符号链接：{item}')
        destination = target / item.name
        if item.is_dir():
            destination.mkdir(parents=True, exist_ok=True)
            copy_tree(item, destination)
        elif item.is_file():
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, destination)


def marker(project_id: str):
    if not project_id or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_' for c in project_id):
        raise ValueError('project.id 只能包含字母、数字、下划线和连字符')
    # Keep existing project guidance recognizable under either skill name.
    return (f'<!-- cfushn_docpro:{project_id}:begin -->', f'<!-- cfushn_docpro:{project_id}:end -->')


def merge_guidance(filename: Path, project_id: str, text: str):
    if is_link(filename):
        raise ValueError(f'不自动改写符号链接规则文件：{filename}')
    before = filename.read_bytes().decode('utf-8') if filename.exists() else ''
    start, end = marker(project_id)
    block = start + '\n' + text.strip() + '\n' + end
    newline = '\r\n' if '\r\n' in before else '\n'
    block = block.replace('\n', newline)
    if before.count(start) != before.count(end) or before.count(start) > 1:
        raise ValueError(f'指南受管区块不完整或重复，请先检查：{filename}')
    if start in before:
        left, right = before.index(start), before.index(end)
        if right < left:
            raise ValueError(f'指南受管区块顺序无效：{filename}')
        after = before[:left] + block + before[right + len(end):]
    else:
        gap = newline * (1 if before.endswith('\n') else 2) if before else ''
        after = before + gap + block + newline
    if after != before:
        # Detect a concurrent edit before replacing the managed block.
        current = filename.read_bytes().decode('utf-8') if filename.exists() else ''
        if current != before:
            raise ValueError(f'指南在写入前发生并发修改：{filename}')
        filename.write_bytes(after.encode('utf-8'))
    return {'path': str(filename), 'changed': after != before}


def initialization_paths(target: Path | None = None, owner_root: Path | None = None):
    """Resolve the project owner and its isolated documentation directory."""
    if target is None and owner_root is None:
        current = Path.cwd()
        target = next((p for p in (current, *current.parents) if (p / 'AGENTS.md').is_file()), current)
    hub = Path.home() / '.docpro'
    if (target or owner_root).absolute() == hub:
        return hub, hub
    if (target or owner_root).resolve().is_relative_to(hub):
        raise ValueError('不能在全局文档内嵌套工程')
    if owner_root is not None:
        owner = owner_root.absolute()
        document = target.absolute() if target is not None else owner / 'docpro'
    else:
        target = target.absolute()
        document, owner = (target, target.parent) if target.name == 'docpro' else (target / 'docpro', target)
    if is_link(owner) or is_link(document):
        raise ValueError('项目或文档目标目录不能是符号链接')
    if owner.exists() and not owner.is_dir():
        raise ValueError(f'项目目录不是文件夹：{owner}')
    try:
        document.resolve().relative_to(owner.resolve())
    except ValueError:
        raise ValueError('--owner-root 必须是文档工程的父目录或自身') from None
    if document != owner and (owner / 'docpro.config.json').exists():
        raise ValueError(f'已有文档工程：{owner}；请原位维护或明确迁移，不重复初始化子工程')
    return document, owner


def install_guidance(target: Path, owner_root: Path | None = None):
    target = target.resolve()
    if not (target / 'docpro.config.json').is_file() and (target / 'docpro/docpro.config.json').is_file():
        owner_root = owner_root if owner_root is not None else target
        target = target / 'docpro'
    if target == Path.home() / '.docpro':
        owner_root = None
    if owner_root is None and target.name == 'docpro':
        owner_root = target.parent
    config = read_json(target / 'docpro.config.json')
    project_id = config['project']['id']
    guidance = (SKILL / 'references/project-guidance.md').read_text(encoding='utf-8')
    guidance = guidance.replace('content/首页.md', config['home']).replace('{{USER_EDIT_NOTE}}', USER_EDIT_NOTE)
    guidance = guidance.replace('{{PROJECT_MEMORY_NOTE}}', PROJECT_MEMORY_NOTE.format(path='.docpro'))
    requests = [(target / 'AGENTS.md', guidance)]
    if owner_root is not None:
        owner_root = owner_root.resolve()
        if not owner_root.is_dir():
            raise ValueError(f'所属项目不存在：{owner_root}')
        try:
            relative = target.resolve().relative_to(owner_root)
        except ValueError:
            raise ValueError('--owner-root 必须是文档工程的父目录或自身') from None
        if relative != Path('.'):
            root = relative.as_posix()
            text = f'''## 项目文档入口

独立 OpenSpec 管理受管项目的正式约定和变更，项目确认记录说明各环境实际生效情况，Docpro 负责项目文档。助手按授权核对主规格、在办变更和现场版本。项目说明和当前共识维护于[{config['project']['title']}](<{root}/{config['home']}>)，维护方法见[文档工程规则](<{root}/AGENTS.md>)，Agent 依据与关联见[暗线入口](<{root}/.docpro/入口.md>)。

文档、资源和内容维护脚本集中在 `{root}/`，与项目主体工作隔离；文档内部相对路径以此目录为基准。先按[主题索引](<{root}/.docpro/index.json>)定位明暗两线；保存后手动刷新统一本地阅读器即可读取原文。首次登记或升级阅读器时，从本项目根运行 `{SKILL.name}` 技能的 `scripts/runtime.py start "{root}"`。

{PROJECT_MEMORY_NOTE.format(path=root + '/.docpro')}

{USER_EDIT_NOTE}

需求或设计变化先更新相关文档再实施；实现发生变化后核对受影响的规格、状态和暗线。代码证明实际行为，不自行替代已约定需求。根据关联局部更新，保留来源身份和待核对差异；本项目其他规则继续适用。'''
            requests.append((owner_root / 'AGENTS.md', text))
    written, pending = [], []
    for filename, body in requests:
        try:
            written.append(merge_guidance(filename, project_id, body))
        except PermissionError as error:
            start, end = marker(project_id)
            pending.append({'path': str(filename), 'reason': str(error), 'block': start + '\n' + body.strip() + '\n' + end})
    return {'written': written, 'guidance_pending': pending}


def initialize(target: Path, overlay: Path, title: str | None, owner_root: Path | None = None,
               project_id: str | None = None):
    if is_link(target):
        raise ValueError('目标目录不能是符号链接')
    target = target.resolve()
    if target.exists() and (not target.is_dir() or any(target.iterdir())):
        raise ValueError(f'目标须不存在或为空目录；现有工程请逐项合并：{target}')
    if not overlay.is_dir():
        raise ValueError(f'模板或案例不存在：{overlay}')
    config = read_json(overlay / 'docpro.config.json')
    if project_id is not None:
        marker(project_id)
    config['project']['id'] = project_id if project_id is not None else 'docpro-' + uuid.uuid4().hex
    if title is not None:
        if not title.strip() or '\n' in title or '\r' in title:
            raise ValueError('项目标题必须是非空单行文字')
        config['project']['title'] = title.strip()
    selected_title = config['project']['title']
    target.mkdir(parents=True, exist_ok=True)
    copy_tree(overlay, target, exclude={'index.html'})
    if overlay.parent == TEMPLATES:
        brand = target / 'public/brand'
        brand.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SKILL / 'assets/brand/logo.svg', brand / 'logo.svg')
    # Template substitution affects Markdown and configuration only, not reader code.
    for name in ('content', '.docpro'):
        for filename in (target / name).rglob('*.md'):
            text = filename.read_text(encoding='utf-8')
            if '{{PROJECT_TITLE}}' in text:
                filename.write_text(text.replace('{{PROJECT_TITLE}}', selected_title), encoding='utf-8')
    write_json(target / 'docpro.config.json', config)
    (target / 'sources').mkdir(exist_ok=True)
    (target / '.gitignore').write_text('.DS_Store\n.docpro/work/\n.docpro/runtime/\n', encoding='utf-8')
    result = install_guidance(target, owner_root)
    return {'target': str(target), 'project_id': config['project']['id'], **result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    init = sub.add_parser('init', help='在项目的 docpro/ 子目录新建文档工程并接入统一阅读器')
    init.add_argument('target', type=Path, nargs='?', help='项目根目录；省略时从当前位置查找最近的 AGENTS.md')
    init.add_argument('--template', choices=['software', 'operations', 'research', 'general'], required=True)
    init.add_argument('--title', required=True)
    init.add_argument('--owner-root', type=Path, help='显式指定所属项目；此时 target 为自定义文档根，省略则使用所属项目/docpro')
    init.add_argument('--no-register', action='store_true', help='仅装配内容工程，待内容迁移完成后再登记统一阅读器')
    init.add_argument('--project-id', help='迁移旧工程时沿用原 project.id')
    example = sub.add_parser('assemble-example', help='将案例内容装配为统一阅读器工程')
    example.add_argument('target', type=Path, nargs='?', help='所属项目根目录；内容装配到其 docpro/ 子目录')
    example.add_argument('--example', choices=list(EXAMPLES), required=True)
    guidance = sub.add_parser('install-guidance', help='幂等合并文档维护指南，不替换无关规则')
    guidance.add_argument('target', type=Path)
    guidance.add_argument('--owner-root', type=Path)
    repair = sub.add_parser('repair-links', help='预览已移动正文的路径修复，显式指定摘要才写入', allow_abbrev=False)
    repair.add_argument('target', type=Path)
    repair.add_argument('--move', nargs=2, action='append', default=[], metavar=('OLD', 'NEW'))
    repair.add_argument('--allow', action='append', default=[], help='允许修改的单个工程相对路径')
    repair.add_argument('--review', action='append', default=[], help='含义变化，排除该旧路径')
    action = repair.add_mutually_exclusive_group()
    action.add_argument('--apply', help='使用预览摘要执行')
    action.add_argument('--undo', help='按撤回编号恢复本批')
    review = sub.add_parser('review-rule', help='只读定位规则变动后的复核候选', allow_abbrev=False)
    review.add_argument('target', type=Path)
    review.add_argument('--topic', required=True)
    review.add_argument('--source', required=True, action='append', help='获准的主题依据文件，可重复')
    review.add_argument('--allow', required=True, action='append', help='获准的正文文件，可重复')
    review.add_argument('--phrase', required=True, action='append', help='旧称或短语，可重复')
    review.add_argument('--previous', help='上次判断所据的 SHA-256 指纹')
    export = sub.add_parser('export', help='离线导出并校验完整阅读器目录',
                            description='生成包含阅读器、正文、搜索和公开资源的快照。无需登记或启动服务，使用现有 Node.js 和阅读器依赖。')
    export.add_argument('project', type=Path, help='含 docpro.config.json 的文档根')
    export.add_argument('destination', type=Path, help='工程外的新目录，父目录须存在。交付整个目录，从 index.html 进入')
    export.add_argument('--allowlist', type=Path, help='独占副本外的获准文件 SHA-256 对照表，构建前后核对')
    args = parser.parse_args()
    if args.command == 'export':
        from offline import export_site
        try:
            export_site(READER, args.project, args.destination, args.allowlist)
            return 0
        except (OSError, ValueError, RuntimeError) as error:
            parser.error(str(error))
    if args.command in ('repair-links', 'review-rule'):
        import subprocess
        options = vars(args).copy()
        options['target'] = str(args.target)
        try:
            return subprocess.run(['node', str(READER / 'scripts' / f'{args.command}.mjs')],
                                  input=json.dumps(options).encode()).returncode
        except OSError as error:
            parser.error(str(error))
    try:
        if args.command == 'init':
            target, owner = initialization_paths(args.target, args.owner_root)
            result = initialize(target, TEMPLATES / args.template, args.title, owner, args.project_id)
        elif args.command == 'assemble-example':
            target, owner = initialization_paths(args.target)
            result = initialize(target, EXAMPLES[args.example], None, owner)
        elif args.command == 'install-guidance':
            result = install_guidance(args.target.resolve(), args.owner_root)
        if args.command in {'init', 'assemble-example'} and not getattr(args, 'no_register', False):
            from runtime import ensure_runtime
            try:
                result['reader'] = ensure_runtime(target=Path(result['target']), kind=args.template if args.command == 'init' else 'software')
            except (OSError, ValueError, KeyError, RuntimeError) as error:
                result['reader_pending'] = str(error)
                print(json.dumps(result, ensure_ascii=False, indent=2))
                print(f'工程已保留；修复后用 scripts/runtime.py start "{result["target"]}" 继续，不要重复 init。', file=sys.stderr)
                return 2
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 2 if result.get('guidance_pending') else 0
    except (OSError, ValueError, KeyError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == '__main__':
    cli_encoding()
    raise SystemExit(main())
