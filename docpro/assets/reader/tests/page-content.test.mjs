import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const source=await readFile(new URL('../src/page-content.ts',import.meta.url),'utf8');
const encrypted=source.includes('NLAB_TEXT');
const code=stripTypeScriptTypes(source).replace(/^import .*;$/gm,'').replace(/export function /g,'function ');
test('原文模式在手动刷新后重新读正文与搜索，不依赖内容分块或自动刷新',async()=>{
 let text='# 第一版',calls=[];
 const payload={live:true,pages:[{id:'笔记.md',body:{src:'live/document/'+encodeURIComponent('笔记.md'),bytes:10}}],search:{src:'live/search',bytes:0}};
 const create=vm.runInNewContext(code+';createPageStore',{URL,document:{baseURI:'http://127.0.0.1:9393/p/notes/'},
  fetch:async(url,options)=>{calls.push([url.pathname,options.cache]);return {ok:true,text:async()=>text,json:async()=>[{id:'笔记.md',text}]}}});
 const old=create(payload);
 assert.equal(await old.load('笔记.md'),'# 第一版');assert.equal((await old.loadSearch())[0].text,'# 第一版');
 text='# 保存后的第二版';
 assert.equal(await old.load('笔记.md'),'# 第一版');assert.equal(calls.length,2);
 const refreshed=create(payload);
 assert.equal(await refreshed.load('笔记.md'),text);assert.equal((await refreshed.loadSearch())[0].text,text);
 assert.equal(calls.length,4);assert.ok(calls.every(call=>call[1]==='no-store'));
});
function fixture(count=35,bodySize=24){
 const registry=encrypted?'NLAB_TEXT':'DOCPRO_TEXT',values=new Map(),contexts=new Map(),requests=[];
 const pages=[{id:'home',markdown:'# 首页'}];
 for(let i=0;i<count;i++){
  const src=(encrypted?'locked/pages/':'page-chunks/')+i.toString(16).padStart(64,'0')+'.js',id='p'+i,body=id+' '+'.'.repeat(bodySize);
  pages.push({id,body:{src,bytes:Buffer.byteLength(body)}});values.set(src,body);contexts.set(src,'page:'+id);
 }
 const searchSrc=(encrypted?'locked/search/':'search-chunks/')+'f'.repeat(64)+'.js';
 const entries=pages.map(page=>({id:page.id,text:'预制 '+page.id}));
 values.set(searchSrc,entries);contexts.set(searchSrc,'search');
 const payload={pages,search:{src:searchSrc,bytes:100}},window={},failures=new Set();
 let removed=0;
 const context={window,URL,setTimeout,clearTimeout,
  decryptContent:async(bundle,scope)=>{assert.equal(scope,bundle.context);return bundle.value},
  document:{baseURI:'file:///synthetic/dist/index.html',createElement:()=>({remove(){removed++}}),head:{append(script){
   const src=script.src.replace('file:///synthetic/dist/','');requests.push(src);
   queueMicrotask(()=>{
    if(failures.delete(src)){script.onerror();return}
    window[registry]??={};window[registry][src]=encrypted?{context:contexts.get(src),value:values.get(src)}:values.get(src);
    script.onload();
   });
  }}},
 };
 const create=vm.runInNewContext(code+';createPageStore',context);
 return {store:create(payload),payload,values,requests,failures,searchSrc,entries,window,registry,removed:()=>removed};
}

test('目录不预读正文或搜索；按页去重且不把正文写回元数据',async()=>{
 const f=fixture();
 assert.equal(f.requests.length,0);assert.equal(f.store.has('home'),true);
 assert.equal(await f.store.load('home'),'# 首页');assert.equal(f.requests.length,0);
 assert.equal(f.store.has('p0'),false);
 const [a,b]=await Promise.all([f.store.load('p0'),f.store.load('p0')]);
 assert.equal(a,b);assert.equal(f.requests.length,1);assert.equal(f.store.has('p0'),true);
 assert.equal(await f.store.load('p0'),a);assert.equal(f.requests.length,1);
 assert.equal(f.payload.pages[1].markdown,undefined);
 assert.equal(f.window[f.registry][f.payload.pages[1].body.src],undefined);
 assert.equal(f.removed(),1);
 await assert.rejects(f.store.load('missing'),/不存在/);
});

test('正文失败可重试，搜索只加载独立预制块并发去重，不遍历加载每页',async()=>{
 const f=fixture(),src=f.payload.pages[1].body.src;
 f.failures.add(src);await assert.rejects(f.store.load('p0'),/加载失败/);
 assert.equal(f.store.has('p0'),false);await f.store.load('p0');assert.equal(f.requests.length,2);
 const [a,b]=await Promise.all([f.store.loadSearch(),f.store.loadSearch()]);
 assert.deepEqual(a,f.entries);assert.equal(a,b);assert.equal(f.requests.length,3);
 assert.equal(f.requests[2],f.searchSrc);assert.equal(f.store.has('p1'),false);
});

test('正文缓存最多32页，命中会刷新最近使用顺序；大页受约2MiB上限约束',async()=>{
 const f=fixture();
 for(let i=0;i<32;i++)await f.store.load('p'+i);
 await f.store.load('p0');await f.store.load('p32');
 assert.equal(f.store.has('p0'),true);assert.equal(f.store.has('p1'),false);assert.equal(f.store.has('p32'),true);
 assert.equal(f.payload.pages.filter(page=>f.store.has(page.id)&&page.id!=='home').length,32);
 const large=fixture(3,600000);await large.store.load('p0');await large.store.load('p1');
 assert.equal(large.store.has('p0'),false);assert.equal(large.store.has('p1'),true);
 const huge=fixture(1,1100000);await huge.store.load('p0');assert.equal(huge.store.has('p0'),false);
});

test('错误分块路径不发请求，损坏搜索索引拒绝并允许重试',async()=>{
 const f=fixture(2);
 f.payload.pages[1].body.src='../outside.js';await assert.rejects(f.store.load('p0'),/正文缺失/);assert.equal(f.requests.length,0);
 f.values.set(f.searchSrc,[{id:'unknown',text:'bad'}]);await assert.rejects(f.store.loadSearch(),/格式无效/);
 f.values.set(f.searchSrc,f.entries);assert.deepEqual(await f.store.loadSearch(),f.entries);
});
test('PDF页索引只允许已发布PDF，保留页号且不预读附件',async()=>{
 const f=fixture(2),assetId='content/paper.pdf';
 f.payload.assets={[assetId]:{mime:'application/pdf',url:'assets/'+ 'a'.repeat(64)+'.pdf'}};
 const pdf={id:'pdf:'+assetId+':3',assetId,page:3,title:'paper.pdf',text:'独有检索词'};
 f.values.set(f.searchSrc,[...f.entries,pdf]);
 assert.equal((await f.store.loadSearch()).at(-1).page,3);assert.deepEqual(f.requests,[f.searchSrc]);
 const broken=fixture(2);broken.values.set(broken.searchSrc,[...broken.entries,pdf]);await assert.rejects(broken.store.loadSearch(),/格式无效/);
});
