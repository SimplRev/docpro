import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {review} from '../scripts/review-rule.mjs';

const primary='content/main.md', source='.docpro/decision.md', example='content/sample.md';
function setup(t) {
  const target=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'review-')));
  t.after(()=>fs.rmSync(target,{recursive:true,force:true}));
  const put=(id,text)=>fs.writeFileSync(path.join(target,id),text);
  for(const dir of ['content','.docpro']) fs.mkdirSync(path.join(target,dir));
  put('.docpro/index.json',JSON.stringify({schemaVersion:1,topics:[
    {id:'delivery',primary,sources:[source+'#版本'],related:['content/check.md']}
  ]}));
  put(source,'机密依据');
  put(primary,'[例](sample.md)');
  put(example,'# 示例\r\n交旧表\r\n[说明](main.md#段落)\n~~~\n旧表\n~~~\n`旧表` [x](旧表)\n[外](https://example.org/content/main.md)');
  put('content/check.md','核对');
  put('content/ignored.md','旧表');
  const options={target,topic:'delivery',source:[source],allow:[primary,example,'content/check.md'],phrase:['旧表']};
  return {options,put};
}

test('one pass, line evidence, no code, destinations, external or unauthorized hits',t=>{
  const {options}=setup(t);
  const r=review(options);
  assert.deepEqual(r.candidates,[
    {file:'content/check.md',roles:['related'],hits:[]},
    {file:primary,roles:['primary'],hits:[]},
    {file:example,roles:[],hits:[{line:2,phrase:'旧表'},{line:3,link:primary}]}
  ]);
  assert.doesNotMatch(JSON.stringify(r),/机密依据|ignored/);
});

test('same scope is stable, evidence, wording, scope and phrases invalidate decisions',t=>{
  const {options,put}=setup(t);
  options.previous=review(options).fingerprint;
  options.allow.reverse();
  assert.equal(review(options).comparison,'unchanged');
  for(const change of [{allow:[primary]},{phrase:['新表']}])
    assert.equal(review({...options,...change}).comparison,'recheck');
  put(source,'v3');
  assert.equal(review(options).comparison,'recheck');
  put(source,'机密依据');
  put(example,'改稿');
  assert.equal(review(options).comparison,'recheck');
});

test('reject missing, unlisted, traversal, linked input and invalid baseline',t=>{
  const {options,put}=setup(t);
  for(const change of [{source:[]},{source:['.docpro/other.md']},{topic:'missing'},{allow:[example]},
    {allow:[primary,'content/../x.md']},{previous:'x'},{phrase:[' ']},{allow:[primary,'content/missing.md']}])
    assert.throws(()=>review({...options,...change}));
  const file=path.join(options.target,example);
  fs.unlinkSync(file);
  fs.symlinkSync(path.join(options.target,source),file);
  assert.throws(()=>review(options),/符号链接/);
  put('.docpro/index.json','{');
  assert.throws(()=>review(options),SyntaxError);
});

test('a confirmed dependency survives phrase removal only within the authorized scope',t=>{
  const {options,put}=setup(t);
  const index='.docpro/index.json';
  const load=()=>JSON.parse(fs.readFileSync(path.join(options.target,index),'utf8'));
  const topic=load();
  put(example,'交旧表');
  const first=review(options);
  assert.deepEqual(first.candidates.find(c=>c.file===example).hits,[{line:1,phrase:'旧表'}]);
  assert.deepEqual(load(),topic);
  put(example,'交清单');
  assert.ok(!review(options).candidates.some(c=>c.file===example));

  // A maintainer confirms the dependency and edits only the existing topic.
  topic.topics[0].related.push(example);
  put(index,JSON.stringify(topic));
  const baseline=review(options);
  put(source,'清单需注明批次号');
  const next=review({...options,previous:baseline.fingerprint});
  assert.equal(next.comparison,'recheck');
  assert.deepEqual(next.candidates.find(c=>c.file===example),{file:example,roles:['related'],hits:[]});
  assert.deepEqual(load(),topic);

  const reads=t.mock.method(fs,'readFileSync');
  const limited=review({...options,allow:[primary],previous:next.fingerprint});
  assert.equal(limited.comparison,'recheck');
  assert.deepEqual(reads.mock.calls.map(call=>path.relative(options.target,call.arguments[0])),
    [index, ...[source,primary].sort()].map(id=>path.normalize(id)));
  assert.doesNotMatch(JSON.stringify(limited),/sample\.md|check\.md|交清单/);
});

test('未命中清单只包含授权范围内没有角色和命中的正文',t=>{
  const {options,put}=setup(t);
  put(example,'改用另一套说法');
  options.allow.push(example);
  const result=review(options);
  assert.deepEqual(result.unmatched,[example]);
  assert.doesNotMatch(JSON.stringify(result),/另一套|ignored/);
  put(example,'旧表');
  assert.deepEqual(review(options).unmatched,[]);
});
