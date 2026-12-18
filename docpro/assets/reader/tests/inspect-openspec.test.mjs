import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {inspectSpecs, progressResult, validateResult} from '../scripts/inspect-openspec.mjs';

test('require the requested object, consistent strict results and exit status',()=>{
  const value = {version:'1.0',items:[{type:'spec',id:'labels',valid:true,issues:[]}],
    summary:{totals:{items:1,passed:1,failed:0}}};
  const parse = (status=0) => validateResult({value,status},['spec/labels']);
  assert.equal(parse()[0].valid,true);
  assert.throws(()=>parse(1));
  value.items[0].id='other';
  assert.throws(()=>parse());
  value.items[0].id='labels';
  value.items[0].issues.push({level:'ERROR'});
  assert.throws(()=>parse());
  value.items[0].valid=false;
  value.summary.totals={items:1,passed:0,failed:1};
  assert.equal(parse(1)[0].valid,false);
  assert.throws(()=>parse());
  value.version='next';
  assert.throws(()=>parse(1));
});

test('progress cannot drift to another change or accept text, negative or impossible counts',()=>{
  const item={name:'copy',completedTasks:1,totalTasks:2};
  assert.deepEqual(progressResult({changes:[item]},'copy'),{done:1,total:2});
  for (const changes of [[],[item,item],[{...item,name:'other'}],
    ...[-1,1.1,'1',3].map(completedTasks=>[{...item,completedTasks}])])
    assert.throws(()=>progressResult({changes},'copy'));
  assert.throws(()=>progressResult('No changes found','copy'));
});

test('reject option injection, missing CLI, project binaries and unsafe scratch before launch',
  {skip:process.platform==='win32'},t=>{
    const scratch=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'spec-test-')));
    t.after(()=>fs.rmSync(scratch,{recursive:true,force:true}));
    const project=path.join(scratch,'demo');
    fs.mkdirSync(path.join(project,'openspec'),{recursive:true});
    const cli=path.join(project,'openspec.js');
    const opts={scratch,project,target:project,cli,capability:['desk'],change:'copy'};
    assert.throws(()=>inspectSpecs(opts),/missing-cli/);
    fs.writeFileSync(cli,'throw Error("never run")');
    assert.throws(()=>inspectSpecs(opts),/untrusted-cli/);
    for (const change of ['../copy','--help','archive','a;echo','copy/b'])
      assert.throws(()=>inspectSpecs({...opts,change}),/invalid-id/);
    assert.throws(()=>inspectSpecs({...opts,scratch:project}),/unsafe-scratch/);
    assert.throws(()=>inspectSpecs({...opts,project:path.join(project,'openspec')}),/ENOENT/);
  });

test('strict warnings fail validation but retain the report',()=>{
  const item={type:'spec',id:'guide',valid:false,issues:[{level:'WARNING'}]};
  const totals={items:1,passed:0,failed:1};
  const value={version:'1.0',items:[item],summary:{totals}};
  assert.deepEqual(validateResult({value,status:1},['spec/guide']),
    [{type:'spec',id:'guide',valid:false,issues:1}]);
  item.valid=true;
  Object.assign(totals,{passed:1,failed:0});
  assert.throws(()=>validateResult({value,status:0},['spec/guide']),/unexpected-output/);
});
