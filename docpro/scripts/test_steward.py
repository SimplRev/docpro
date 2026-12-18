import tempfile
import unittest
from pathlib import Path

from steward import checkpoint, snapshot


class StewardTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        for name in 'abc':
            (self.root / name).write_text(name)
        self.scope = dict(context=['topic', 'v1'], files=dict(a='source', b='edit', c='locked'),
                          seeds=['a'], relations=[['b', '依据', 'a', 'a'], ['a', '示例', 'b', 'a']])

    def test_replay(self):
        def run(*args):
            return checkpoint(self.root, self.scope, *args)
        result = run()
        self.assertEqual(result['unmatched'], ['c'])
        old = result['fingerprint']
        self.assertFalse(run(old)['review'])
        self.assertTrue(run(old, True)['review'])
        (self.root / 'c').write_text('changed')
        self.assertTrue(run(old)['review'])
        old = run()['fingerprint']
        self.scope['files']['b'] = 'locked'
        self.assertTrue(run(old)['review'])
        self.scope['relations'].append(['a', 'alias', 'c', 'a'])
        self.assertTrue(run(run()['fingerprint'])['review'])
        self.assertEqual(run()['unmatched'], ['c'])

    def test_no_expansion(self):
        (self.root / 'a').unlink()
        (self.root / 'a').symlink_to('b')
        with self.assertRaises(ValueError):
            checkpoint(self.root, self.scope)
        self.scope['files'].pop('a')
        self.scope['seeds'] = ['b']
        result = checkpoint(self.root, self.scope)
        self.assertEqual(result['unknown'], 2)
        self.assertNotIn('a', result['versions'])

    def test_drift(self):
        base = self.root / 'openspec'
        base.mkdir()
        (base / 'config.yaml').write_text('schema: spec-driven')
        spec = base / 'spec.md'
        spec.write_text('### Requirement: One')
        before = snapshot(self.root)
        spec.write_text('### Requirement: One\n#### Scenario: Extra')
        self.assertNotEqual(snapshot(self.root), before)
        (base / 'nested').symlink_to(self.root)
        with self.assertRaises(ValueError):
            snapshot(self.root)

    def test_copy(self):
        from steward import check_delivery, digest
        grant = {name: digest(name.encode()) for name in 'abc'}
        self.assertEqual(check_delivery(self.root, grant)['count'], 3)
        with self.assertRaises(ValueError):
            check_delivery(self.root, {'a': grant['a']})
        (self.root / 'b').write_text('late')
        with self.assertRaises(ValueError):
            check_delivery(self.root, grant)
        (self.root / 'b').unlink()
        with self.assertRaises(ValueError):
            check_delivery(self.root, grant)

    def test_planning(self):
        from steward import check_plan
        changes = self.root / 'openspec/changes'
        (changes / 'example').mkdir(parents=True)
        plan = dict(changeName='example', schemaName='spec-driven', isComplete=True,
                    planningHome=dict(kind='repo', root=str(self.root), changesDir=str(changes)),
                    changeRoot=str(changes / 'example'),
                    actionContext=dict(mode='repo-local', sourceOfTruth='repo',
                                       allowedEditRoots=[str(self.root)], linkedContext=[],
                                       requiresAffectedAreaSelection=False))
        check_plan(self.root, plan, 'example', '1.4.1')
        for name, version in [('other', '1.4.1'), ('example', '0.0.0')]:
            with self.assertRaises(ValueError):
                check_plan(self.root, plan, name, version)
        plan['actionContext']['allowedEditRoots'] = []
        with self.assertRaises(ValueError):
            check_plan(self.root, plan, 'example', '1.4.1')

    def test_export_preflight(self):
        import json
        import offline
        src = self.root / 'docs'
        src.mkdir()
        grant = self.root / 'grant.json'
        grant.write_text(json.dumps({'page': 'old'}))
        (src / 'page').write_text('changed')
        with self.assertRaisesRegex(ValueError, '版本已变化'):
            offline.export_site(self.root, src, self.root / 'output', grant)
        with self.assertRaisesRegex(ValueError, '独立批准清单'):
            offline.export_site(self.root, src, self.root / 'output', src / 'page')
        self.assertFalse((self.root / 'output').exists())

    def test_external_grant(self):
        from steward import external_json
        root = self.root / 'docs'
        root.mkdir()
        (root / 'self').write_text('{}')
        link = self.root / 'link'
        link.symlink_to(root / 'self')
        for path in [link, root / 'self']:
            with self.assertRaises(ValueError):
                external_json(root, path)

    def test_pending_and_inputs(self):
        import json
        from steward import check_delivery, manifest
        self.scope['pending'] = ['unresolved']
        old = checkpoint(self.root, self.scope)['fingerprint']
        self.assertTrue(checkpoint(self.root, self.scope, old)['review'])
        (self.root / '.docpro').mkdir()
        (self.root / 'docpro.config.json').write_text(json.dumps(dict(
            home='a', documents={}, publish=dict(sources=[], assets=[]))))
        index = self.root / '.docpro/index.json'
        names = ['docpro.config.json', '.docpro/index.json', 'a', 'b', 'c']
        index.write_text(json.dumps(dict(topics=[dict(primary='a', sources=['restricted'])])))
        with self.assertRaisesRegex(ValueError, '主题索引'):
            check_delivery(self.root, manifest(self.root, names))
        index.write_text(json.dumps(dict(topics=[dict(primary='a')])))
        self.assertEqual(check_delivery(self.root, manifest(self.root, names))['count'], 5)
        with self.assertRaises(ValueError):
            manifest(self.root, ['../other'])
