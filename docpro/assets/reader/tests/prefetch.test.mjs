import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrefetcher,directPageIds,prefetchAllowed} from '../src/prefetch.ts';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t,onCached){
 const globals=['document','navigator','requestIdleCallback','cancelIdleCallback'];
 const original=new Map(globals.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const callbacks=new Map(),events=new Map(),calls=[],pending=[],cached=new Set();let counter=0;
 const document={hidden:false,addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)};
 const navigator={connection:{saveData:false,effectiveType:'4g'}};
 const values={document,navigator,requestIdleCallback:fn=>{const id=++counter;callbacks.set(id,fn);return id},cancelIdleCallback:id=>callbacks.delete(id)};
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 const store={has:id=>cached.has(id),load:id=>{calls.push(id);return new Promise((resolve,reject)=>pending.push({id,resolve:value=>{cached.add(id);resolve(value)},reject}))}};
 const prefetch=createPrefetcher(store,onCached);
 t.after(()=>{prefetch.dispose();for(const key of globals){const descriptor=original.get(key);if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}});
 return {prefetch,store,document,navigator,events,calls,pending,cached,callbacks,idle(){const first=callbacks.entries().next().value;if(first){callbacks.delete(first[0]);first[1]()}}};
}
const pages=(count,bytes=1024)=>Array.from({length:count},(_,i)=>({id:`p${i}`,bytes}));
test('一层入口去重，不遍历没有入口的目录或孙节点',()=>{
 assert.deepEqual(directPageIds([{pageId:'a',children:[{pageId:'grandchild'}]},{children:[{pageId:'deep'}]},{pageId:'b'},{pageId:'a'}]),['a','b']);
});
test('空闲才开始，一个后台请求在途；小目录全部预取但最多8页',async t=>{
 const f=fixture(t);f.prefetch.plan(pages(12));assert.deepEqual(f.calls,[]);
 for(let i=0;i<8;i++){f.idle();assert.equal(f.calls.length,i+1);assert.equal(f.callbacks.size,0);f.pending[i].resolve('body');await tick()}
 f.idle();assert.equal(f.calls.length,8);
});
test('总预算512KiB，大页面跳过；已缓存入口不请求',async t=>{
 const f=fixture(t);f.cached.add('cached');f.prefetch.plan([{id:'cached',bytes:1},{id:'large',bytes:600*1024},...pages(5,200*1024)]);
 for(let i=0;i<2;i++){f.idle();f.pending[i].resolve('body');await tick()}
 f.idle();assert.deepEqual(f.calls,['p0','p1']);
});
test('导航取消旧队列；前台直接加载不等待后台',async t=>{
 const f=fixture(t);f.prefetch.plan(pages(3));f.idle();f.prefetch.reset();
 const foreground=f.store.load('foreground');assert.deepEqual(f.calls,['p0','foreground']);
 f.pending[0].resolve('old');await tick();f.idle();assert.deepEqual(f.calls,['p0','foreground']);
 f.pending[1].resolve('current');assert.equal(await foreground,'current');
});
test('明确悬停提示提到队首，仍不并发开启后台请求',async t=>{
 const f=fixture(t);f.prefetch.plan(pages(3));f.idle();f.prefetch.hint({id:'hover',bytes:100});
 assert.deepEqual(f.calls,['p0']);f.pending[0].resolve('body');await tick();f.idle();assert.deepEqual(f.calls,['p0','hover']);
 f.pending[1].resolve('body');await tick();
});
test('隐藏、省流或2g时禁后台；回到可见继续未完成队列',async t=>{
 const f=fixture(t);
 for(const type of ['2g','slow-2g']){f.navigator.connection.effectiveType=type;assert.equal(prefetchAllowed(),false)}
 f.navigator.connection.effectiveType='4g';f.navigator.connection.saveData=true;assert.equal(prefetchAllowed(),false);
 f.navigator.connection.saveData=false;f.document.hidden=true;f.prefetch.plan(pages(2));assert.equal(f.callbacks.size,0);
 f.document.hidden=false;f.events.get('visibilitychange')();f.idle();assert.deepEqual(f.calls,['p0']);
 f.document.hidden=true;f.pending[0].resolve('body');await tick();assert.equal(f.callbacks.size,0);
});
test('后台失败不阻止后续页面；再次明确打开可重试',async t=>{
 const f=fixture(t);f.prefetch.plan(pages(2));f.idle();f.pending[0].reject(Error('offline'));await tick();f.idle();assert.deepEqual(f.calls,['p0','p1']);
 f.pending[1].resolve('body');await tick();f.prefetch.plan([{id:'p0',bytes:100}]);f.idle();assert.deepEqual(f.calls,['p0','p1','p0']);
});
test('预览等待在途正文，预取通知只来自成功写入的那一页',async t=>{
 const ready=[],f=fixture(t,id=>ready.push([id,f.store.has(id)]));
 const [a,b]=pages(2);
 f.prefetch.plan([a,b]);f.idle();f.prefetch.hint(a);f.prefetch.hint(a);
 assert.deepEqual(ready,[]);assert.deepEqual(f.calls,['p0']);
 f.pending[0].resolve('body');await tick();f.idle();
 assert.deepEqual(f.calls,['p0','p1']);assert.deepEqual(ready,[['p0',true]]);
 f.pending[1].reject(Error('offline'));await tick();
 assert.deepEqual(ready,[['p0',true]]);
});
test('切换项目后旧队列不再唤起预览',async t=>{
 const ready=[],f=fixture(t,id=>ready.push(id));
 f.prefetch.plan(pages(2));f.idle();f.prefetch.dispose();
 f.pending[0].resolve('late');await tick();f.idle();
 assert.deepEqual(ready,[]);assert.deepEqual(f.calls,['p0']);
});
