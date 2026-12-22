import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {repair} from '../scripts/repair-links.mjs';
import {checkContent} from '../scripts/check-content.mjs';

const home='content/home.md', old='content/a/sub/旧 文.md', next='content/a/新 文.md';
const config='docpro.config.json', index='.docpro/index.json', landing='content/a/index.md';
const role={order:1,nav:{label:old}};
const link='[说明](a/sub/旧%20文.md#细节 "标题")';
function fixture(t) {
  const target=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'moves-')));
  t.after(()=>fs.rmSync(target,{recursive:true,force:true}));
  const put=(id,data)=>{
    fs.mkdirSync(path.dirname(path.join(target,id)),{recursive:true});
    fs.writeFileSync(path.join(target,id),data);
  };
  put(home,['# 首页',link,'`'+link+'`','~~~',link,'~~~','[外](https://example.org/)',''].join('\r\n'));
  put(next,'# 新\n## 细节\n[回](../index.md)\n');
  put(landing,'# 导览\n');
  put(config,JSON.stringify({schemaVersion:1,project:{id:'demo',title:'测试'},home,
    sections:[{id:'a',title:'甲',landing}],documents:{[old]:role,[landing]:role},
    publish:{assets:[],sources:[],aliases:{}}},null,3));
  put(index,JSON.stringify({schemaVersion:1,topics:[{id:'a',title:old,primary:old,related:[old+'#细节']}]}));
  put('.docpro/history.md',link);
  put('sources/raw.md',link);
  const opts={target,move:[[old,next]],allow:[home,next,index,config],review:[],apply:null,undo:null};
  const get=id=>fs.readFileSync(path.join(target,id),'utf8');
  const snapshot=()=>Object.fromEntries(fs.readdirSync(target,{recursive:true}).sort()
    .filter(id=>fs.statSync(path.join(target,id)).isFile()&&!id.startsWith('.docpro/work/')).map(id=>[id,get(id)]));
  const cli=(...args)=>JSON.parse(execFileSync(process.platform==='win32'?'python':'python3',
    ['-B',path.resolve(import.meta.dirname,'../../../scripts/docpro.py'),'repair-links',target,
     '--move',old,next,...opts.allow.flatMap(id=>['--allow',id]),...args],{encoding:'utf8'}));
  return {target,opts,put,get,snapshot,cli};
}

test('real CLI preview, apply, checker, repeat, undo byte comparison',async t=>{
  const {target,get,snapshot,cli}=fixture(t);
  const before=snapshot(), plan=cli();
  assert.deepEqual(snapshot(),before);
  assert(!fs.existsSync(path.join(target,'.docpro/work')));
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.changes.length,5);
  const result=cli('--apply',plan.token);
  assert.deepEqual((await checkContent(target)).errors,[]);
  assert.equal(get(home),before[home].replace('a/sub/旧%20文.md','a/%E6%96%B0%20%E6%96%87.md'));
  assert.equal(get(next),before[next].replace('../index.md','index.md'));
  assert.equal(get(config),before[config].replace(old,next));
  assert.equal(JSON.parse(get(index)).topics[0].title,old);
  for(const id of ['sources/raw.md','.docpro/history.md']) assert.equal(get(id),before[id]);
  assert.deepEqual(cli().changes,[]);
  cli('--undo',result.undo);
  assert.deepEqual(snapshot(),before);
});

test('ambiguous, changed meaning, missing, link and escape are never inferred',async t=>{
  const {opts,target,snapshot}=fixture(t);
  const before=snapshot();
  for(const delta of [{move:[[old,next],[old,landing]]},{review:[old]},{move:[[old,'../bad.md']]},
                       {move:[[old,'content/a/none.md']]},{allow:[]}]){
    const plan=await repair({...opts,...delta});
    assert(plan.issues.length);
    assert.deepEqual(plan.changes,[]);
  }
  assert.deepEqual(snapshot(),before);
  fs.unlinkSync(path.join(target,next));
  fs.symlinkSync(path.join(target,landing),path.join(target,next));
  assert.match((await repair(opts)).issues[0].reason,/符号链接/);
});

test('missing anchor, unauthorized source and stale target',async t=>{
  const {opts,put,get}=fixture(t);
  const plan=await repair(opts);
  put(next,get(next)+'\n追加');
  await assert.rejects(repair({...opts,apply:plan.token}),/过期/);
  put(home,get(home)+'\n[x](../../bad.md)\n');
  put(next,'# 新');
  const draft=await repair({...opts,allow:[config]});
  assert(draft.issues.some(i=>i.reason.includes('章节')));
  assert(draft.issues.some(i=>i.reason.includes('越界')));
  assert(draft.issues.some(i=>i.reason==='未授权'));
  assert(draft.changes.every(c=>c.file===config));
});

test('interrupted batch recovers and later edits prevent undo',async t=>{
  const {opts,snapshot,put,get}=fixture(t);
  const before=snapshot(), {token}=await repair(opts);
  let n=0,id;
  await assert.rejects(repair({...opts,apply:token},(root,file,original,after)=>{
    if (++n===2) throw Error('中断');
    put(file,after);
  }),e=>{id=e.message.split('--undo ')[1];return !!id;});
  assert.notDeepEqual(snapshot(),before);
  await repair({...opts,undo:id});
  assert.deepEqual(snapshot(),before);
  const result=await repair({...opts,apply:token});
  put(home,get(home)+'后续编辑');
  const edited=snapshot();
  await assert.rejects(repair({...opts,undo:result.undo}),/冲突/);
  assert.deepEqual(snapshot(),edited);
});

test('read-only impact includes every file and narrow execution keeps unauthorized bytes',async t=>{
  const {opts,get,snapshot}=fixture(t);
  const before=snapshot();
  const impact=await repair({...opts,allow:[]});
  assert.deepEqual(new Set(impact.issues.filter(i=>i.reason==='未授权').map(i=>i.file)),new Set(opts.allow));
  const scope={...opts,allow:[config,index]};
  const plan=await repair(scope);
  await repair({...scope,apply:plan.token});
  assert.equal(get(home),before[home]);
  assert.equal(get(next),before[next]);
  assert.notEqual(get(index),before[index]);
});

test('changed dependency during write reported and never reverted as part of undo',async t=>{
  const {opts,put,get}=fixture(t);
  const {token}=await repair(opts);
  let id;
  await assert.rejects(repair({...opts,apply:token},(root,file,original,after)=>{
    put(file,after);
    put(landing,'# 编辑');
  }),e=>{id=e.message.split('--undo ')[1];return !!id && /复查失败/.test(e.message);});
  await repair({...opts,undo:id});
  assert.equal(get(landing),'# 编辑');
});

test('repeated move preview leaves existing relative destinations and aliases alone',async t=>{
  const {opts,put,get}=fixture(t);
  put(next,'# 新\n## 细节\n[已有](index.md)\n');
  const plan=await repair(opts);
  assert(!plan.changes.some(c=>c.file===next));
  const data=JSON.parse(get(config));
  data.publish.aliases['content/alias.md']=old;
  put(config,JSON.stringify(data));
  const blocked=await repair(opts);
  assert(!blocked.changes.length);
  assert.match(blocked.issues[0].reason,/别名/);
});

for (const action of ['apply','undo']) {
  test(action+' preserves a save after final read on the second file',async t=>{
    const {target,opts,get}=fixture(t);
    const {token}=await repair(opts);
    const request=action==='apply' ? {...opts,apply:token} : {...opts,undo:(await repair({...opts,apply:token})).undo};
    const rename=fs.renameSync;
    let count=0, edited, error;
    t.mock.method(fs,'renameSync',(from,to)=>{
      // Intercept either direct replacement (old implementation) or capture of the live path.
      const live=[from,to].find(p=>opts.allow.some(id=>path.join(target,id)===p));
      if (live && ++count===2) {
        edited=path.relative(target,live);
        fs.writeFileSync(live,'刚保存的版本');
      }
      return rename(from,to);
    });
    try { await repair(request); } catch(e) { error=e; }
    assert(edited);
    assert.equal(get(edited),'刚保存的版本');
    assert.match(error?.message,/冲突.*repair-/);
  });
}

for (const action of ['apply','undo']) {
  test(action+' refuses a recreated path and retains the displaced bytes',async t=>{
    const {opts,target,get}=fixture(t);
    const {token}=await repair(opts);
    const request=action==='apply' ? {...opts,apply:token} : {...opts,undo:(await repair({...opts,apply:token})).undo};
    const link=fs.linkSync;
    let saved, file, original;
    t.mock.method(fs,'linkSync',(src,dst)=>{
      if (!file && opts.allow.some(id=>path.join(target,id)===dst)) {
        file=path.relative(target,dst);
        saved=path.join(path.dirname(src),'saved');
        original=fs.readFileSync(saved);
        fs.writeFileSync(dst,'空档中新建',{flag:'wx'});
      }
      return link(src,dst);
    });
    await assert.rejects(repair(request),e=>e.message.includes(saved)&&/冲突/.test(e.message));
    assert.equal(get(file),'空档中新建');
    assert.deepEqual(fs.readFileSync(saved),original);
  });
}

test('unsupported hard links abort before capture',async t=>{
  const {opts,snapshot}=fixture(t);
  const before=snapshot(), {token}=await repair(opts);
  t.mock.method(fs,'linkSync',()=>{throw Error('unsupported');});
  await assert.rejects(repair({...opts,apply:token}),/unsupported.*恢复目录/);
  assert.deepEqual(snapshot(),before);
});

test('real second install fails, first edit rolls back, repeat undo is empty',async t=>{
  const {opts,snapshot}=fixture(t);
  const before=snapshot(), {token}=await repair(opts);
  const link=fs.linkSync;
  let n=0,id;
  t.mock.method(fs,'linkSync',(src,dst)=>{
    if (path.basename(src)==='staged' && path.basename(dst)!=='probe' && ++n===2) throw Error('second install');
    return link(src,dst);
  });
  await assert.rejects(repair({...opts,apply:token}),e=>{
    id=e.message.split('--undo ')[1];
    return !!id && /second install/.test(e.message);
  });
  assert.deepEqual((await repair({...opts,undo:id})).restored,[config]);
  assert.deepEqual(snapshot(),before);
  assert.deepEqual((await repair({...opts,undo:id})).restored,[]);
});

test('a write through a descriptor opened before capture remains recoverable',async t=>{
  const {opts,target,get}=fixture(t);
  const {token}=await repair(opts);
  const fd=fs.openSync(path.join(target,config),'a');
  try {
    const result=await repair({...opts,apply:token});
    fs.writeSync(fd,'迟到保存');
    assert(fs.readFileSync(path.join(result.recovery,config,'saved'),'utf8').endsWith('迟到保存'));
    assert(!get(config).endsWith('迟到保存'));
  } finally { fs.closeSync(fd); }
});

test('interrupted undo resumes with the same id without rewriting restored files',async t=>{
  const {opts,snapshot}=fixture(t);
  const before=snapshot(), {token}=await repair(opts);
  const {undo}=await repair({...opts,apply:token});
  const link=fs.linkSync;
  let n=0;
  t.mock.method(fs,'linkSync',(src,dst)=>{
    if (path.basename(src)==='staged' && path.basename(dst)!=='probe' && ++n===2) throw Error('undo install');
    return link(src,dst);
  });
  await assert.rejects(repair({...opts,undo}),/undo install.*恢复目录/);
  assert.equal((await repair({...opts,undo})).restored.length,3);
  assert.deepEqual(snapshot(),before);
});
