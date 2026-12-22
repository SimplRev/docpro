"""Private reading state. No document writes, and no filesystem lookup by client input."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import uuid

COLORS = ('orange', 'green', 'blue')
FILTERS = ('all', 'default', 'read', 'star', *COLORS)
EMPTY = {'read': False, 'star': False, 'color': '', 'rev': ''}
ALL = {'name': 'all', 'rev': ''}


def identities(project, payload):
    """The route ID of a generated attachment is not its persistent identity."""
    if payload is None:
        return {page: 'path:' + page for page in project['pages']}, {}
    config = payload['config']
    keys = {}
    if config.get('mode') == 'documents':
        def walk(nodes):
            for node in nodes:
                if node['kind'] == 'document':
                    keys[node['pageId']] = 'path:' + node['id']
                walk(node['children'])
        walk(config['tree'])
    else:
        for page in payload['pages']:
            route = page['id']
            uid = config.get('documents', {}).get(route, {}).get('id')
            keys[route] = 'id:' + uid if isinstance(uid, str) and uid.strip() else 'path:' + route
    if len(set(keys.values())) != len(keys):
        raise ValueError('文档标识重复，无法安全保存标记')
    aliases = {old: target for old, target in (payload.get('aliases') or {}).items()
               if old and old not in keys and old not in payload.get('assets', {}) and target in keys}
    return keys, aliases


def valid_record(item, is_filter=False):
    if not isinstance(item, dict) or not isinstance(item.get('rev'), str) or not re.fullmatch(
            r'(?:[a-f0-9]{32})?', item['rev']):
        return False
    if is_filter:
        return item.keys() == ALL.keys() and item['name'] in FILTERS
    return (item.keys() == EMPTY.keys() and type(item['read']) is bool and
            type(item['star']) is bool and item['color'] in ('', *COLORS))


def matches(mark, name):
    if name == 'default':
        return not (mark['read'] or mark['star'])
    if name in COLORS:
        return mark['color'] == name
    return name == 'all' or mark[name]


def apply_labels(leaf, project, payload, request):
    """Validate all fields before committing a single locked change to the leaf."""
    keys, aliases = identities(project, payload)
    state = leaf.get('documentLabels', {'project': project['id'], 'marks': {}, 'filter': ALL})
    if (not isinstance(state, dict) or state.get('project') != project['id']
            or not valid_record(state.get('filter'), True) or not isinstance(state.get('marks'), dict)
            or not all(valid_record(m) for m in state['marks'].values())):
        raise ValueError('文档标记损坏或项目身份已变，已保留原记录')
    marks = state['marks']
    # Only follow one published, unambiguous alias, never a title or source digest.
    moved = {}
    for old, target in aliases.items():
        if 'path:' + old in marks:
            moved.setdefault(target, []).append('path:' + old)
    for target, candidates in moved.items():
        if len(candidates) == 1 and keys[target] not in marks:
            marks[keys[target]] = marks.pop(candidates[0])

    fields = set(request)
    reset = fields == {'reset', 'expect'}
    inspect = fields == {'inspect'}
    reader_reset = fields in ({'document', 'mark', 'resetFilter'}, {'document', 'mark', 'resetFilter', 'filter'})
    if not (reset or inspect or reader_reset or fields in (set(), {'document', 'mark'}, {'filter'},
                                            {'document', 'mark', 'filter'})):
        raise ValueError('文档标记请求无效')
    if fields - {'filter'}:
        route = request['reset' if reset else 'inspect' if inspect else 'document']
        if not isinstance(route, str) or route not in keys:
            raise ValueError('须指定当前项目中确切的文档标识')
        key = keys[route]
        current = marks.get(key, EMPTY)
        if not inspect:
            patch = {'expect': request['expect'], 'next': {**EMPTY, 'rev': uuid.uuid4().hex}} if reset else request['mark']
            updated = checked_update(current, patch)
            if reset and not (current['read'] or current['star'] or current['color']):
                return {'project': project['id'], 'document': route, 'mark': current}
            if reader_reset:
                selected = state['filter']
                last = not any(matches(updated if k == key else marks.get(k, EMPTY), selected['name'])
                               for k in keys.values())
                if (updated != {**EMPTY, 'rev': updated['rev']} or not updated['rev']
                        or not (current['read'] or current['star'] or current['color'])
                        or selected['rev'] != request['resetFilter'] or last != ('filter' in request)):
                    raise ValueError('标记或筛选已变化，未重置')
            marks[key] = updated
    if 'filter' in request:
        state['filter'] = checked_update(state['filter'], request['filter'], True)
        if reader_reset and state['filter']['name'] != 'all':
            raise ValueError('重置只能在最后一项消失时回到全部')
    if fields and not inspect:
        if state['filter']['name'] != 'all' and not any(
                matches(marks.get(k, EMPTY), state['filter']['name']) for k in keys.values()):
            state['filter'] = {**ALL, 'rev': uuid.uuid4().hex}
        leaf['documentLabels'] = state
    if inspect or reset:
        return {'project': project['id'], 'document': route, 'mark': marks.get(key, EMPTY)}
    return {'filter': state['filter'], 'marks': {doc: marks[key] for doc, key in keys.items() if key in marks}}


def checked_update(previous, patch, is_filter=False):
    if not isinstance(patch, dict) or set(patch) != {'expect', 'next'} or not valid_record(patch['next'], is_filter):
        raise ValueError('文档标记格式无效')
    if previous['rev'] != patch['expect']:
        raise ValueError('标记或筛选已被其他操作更新')
    record = patch['next']
    if record['rev'] == previous['rev'] or (not record['rev'] and record != (ALL if is_filter else EMPTY)):
        raise ValueError('文档标记版本无效')
    return record


def main():
    from preview_server import local_request, service_status

    parser = argparse.ArgumentParser(description='只核查一篇文档。仅在用户明确要求后凭已核版本重置。')
    parser.add_argument('--root', type=Path, default=Path.home() / '.docpro/.docpro/runtime')
    parser.add_argument('--project', required=True)
    parser.add_argument('--document', required=True)
    parser.add_argument('--reset', action='store_true')
    parser.add_argument('--expect', help='最近核对的 rev')
    args = parser.parse_args()
    if not re.fullmatch('[A-Za-z0-9_-]+', args.project) or args.reset != (args.expect is not None):
        parser.error('请核对项目 ID，重置须同时给出 --reset 和 --expect')
    try:
        service = service_status(args.root)
        if not service:
            parser.error('本机阅读服务未就绪')
        def call(data):
            return local_request(service['url'] + 'api/projects/' + args.project + '/labels', data, service['token'])
        query = {'inspect': args.document}
        result = call(query)
        if args.reset:
            if result['mark']['rev'] != args.expect:
                parser.error('记录已变，未重置')
            updated = call({'reset': args.document, 'expect': args.expect})
            result = call(query)
            if result != updated or result['mark'] != {**EMPTY, 'rev': updated['mark']['rev']}:
                parser.error('重置后记录已变化，请重新核对')
        print(json.dumps(result, ensure_ascii=False))
    except (ValueError, KeyError, OSError) as exc:
        parser.error(f'核对失败，请检查项目、文档和当前版本后重查 ({type(exc).__name__})')


if __name__ == '__main__':
    main()
