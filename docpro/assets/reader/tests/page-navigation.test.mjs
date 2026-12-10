import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';

const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
const mount=source.match(/async function mount\(id:string[\s\S]*?\n\}/)?.[0];
assert.ok(mount);
function element(){return {children:[],dataset:{},style:{},classList:{toggle(){}},textContent:'',setAttribute(){},removeAttribute(name){delete this[name]},dispatchEvent(){},append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},querySelector(){return null},querySelectorAll(){return []}}}
function fixture({service=false,hash='#/b',existingAnchor='',cover}={}){
 const docs=new Map(['a','b','home'].map(id=>[id,{id,title:id,body:{src:`${id}.js`,bytes:100}}]));
 const elements=new Map(),article=element(),pending=[],rendered=[],downloads=[],plans=[],focuses=[],replaced=[];
 const location={hash};article.querySelector=selector=>existingAnchor&&selector===`[id="${existingAnchor}"]`?{getBoundingClientRect:()=>({top:300})}:null;
 const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)};
 const context={docs,payload:{config:{project:{title:'Fixture',cover}}},article,$,pageNodes:new Map(),expanded:new Set(),home:'home',defaultCover:'/shared/default-cover.jpg',resource:path=>path,resolveResource:async path=>path,
  location,globalNavigation:service?{align(){},recordFocus:hash=>focuses.push(hash)}:undefined,CSS:{escape:value=>value},
  readRoute:()=>({id:'b',anchor:decodeURIComponent(location.hash.split('/').slice(2).join('/'))}),routeURL:id=>'#/'+encodeURIComponent(id),
  history:{state:{fixture:true},replaceState(_state,_title,url){location.hash=url;replaced.push(url)}},
  pageStore:{has:()=>false,load:id=>new Promise((resolve,reject)=>pending.push({id,resolve,reject}))},
  prefetch:{reset(){}},clearTimeout,clearDownload(){},renderNav(){},syncPanels(){},escape:text=>text,
  document:{body:element(),querySelector:()=>element(),createElement:()=>element()},outlineCollapsed:false,
  setDownload:(_doc,markdown)=>downloads.push(markdown),renderMarkdown:async(_body,markdown)=>{rendered.push(markdown);return ()=>{}},
  prepareHeadings(){},buildOutline(){},positions:{},Event,wikiNav:$('wiki-nav'),scroller:{scrollTop:0,dispatchEvent(){},getBoundingClientRect:()=>({top:0})},requestAnimationFrame:fn=>fn(),markOutline(){},revealHeading(){},updateBackToTop(){},savePosition(){},syncNav(){},prefetchChildren:id=>plans.push(id),
 };
 const api=vm.runInNewContext(stripTypeScriptTypes(`let activeDoc,current,mountedDoc,hoverTimer,explicitHeading,headingFeedback,headings=[],outlineLinks=[],cleanup=()=>{},generation=0,restoring=false;\n${mount}\n({mount,state:()=>({activeDoc,mountedDoc,generation,restoring})})`),context);
 return {api,article,pending,rendered,downloads,plans,focuses,replaced,location,elements};
}
test('首页默认封面内置；项目专属封面优先；正文页不显示封面',async()=>{
 for(const cover of [undefined,'assets/project-cover.jpg']){
  const f=fixture({cover}),home=f.api.mount('home');f.pending[0].resolve('# 首页\n正文');await home;
  assert.equal(f.elements.get('cover-image').src,cover?'/'+cover:'/shared/default-cover.jpg');
  assert.equal('defaultCover' in f.elements.get('cover-image').dataset,!cover);
  assert.equal(f.elements.get('cover-image').hidden,false);
  const article=f.api.mount('a');f.pending[1].resolve('# a\n正文');await article;
  assert.equal(f.elements.get('cover-image').hidden,true);assert.equal(f.elements.get('cover-image').src,undefined);
  assert.equal('defaultCover' in f.elements.get('cover-image').dataset,false);
 }
});
test('正文加载期间可导航；旧正文晚到不渲染、不覆盖下载或预取目标',async()=>{
 const f=fixture(),old=f.api.mount('a'),current=f.api.mount('b');
 assert.deepEqual(f.pending.map(p=>p.id),['a','b']);
 f.pending[1].resolve('# b\n新正文');await current;
 f.pending[0].resolve('# a\n旧正文');await old;
 assert.deepEqual(f.rendered,['新正文']);assert.deepEqual(f.downloads,['# b\n新正文']);assert.deepEqual(f.plans,['b']);
 assert.equal(f.api.state().mountedDoc,'b');
});
test('加载失败保留目录入口与重试按钮，再次打开同文档能够成功',async()=>{
 const f=fixture(),first=f.api.mount('a');f.pending[0].reject(Error('offline'));await first;
 const body=f.article.children.at(-1);assert.match(body.textContent,/加载失败/);assert.equal(body.children.at(-1).textContent,'重试');assert.equal(f.api.state().mountedDoc,undefined);
 const retry=f.api.mount('a');f.pending[1].resolve('# a\n已恢复');await retry;
 assert.deepEqual(f.rendered,['已恢复']);assert.equal(f.api.state().mountedDoc,'a');
});
test('服务导航只登记成功挂载的当前路由，不登记迟到或失败的旧正文',async()=>{
 const f=fixture({service:true}),old=f.api.mount('a'),current=f.api.mount('b');
 f.pending[1].resolve('# b\n正文');await current;f.pending[0].resolve('# a\n迟到');await old;
 assert.deepEqual(f.focuses,['#/b']);
 const broken=fixture({service:true}),failed=broken.api.mount('a');broken.pending[0].reject(Error('offline'));await failed;assert.deepEqual(broken.focuses,[]);
});
test('失效章节先修正URL回文档，再保存focus；历史滚动恢复也核验URL章节',async()=>{
 for(const [anchor,position] of [['missing',undefined],['',240]]){
  const f=fixture({service:true,hash:'#/b/missing'}),mounted=f.api.mount('b',anchor,position);f.pending[0].resolve('# b\n正文');await mounted;
  assert.deepEqual(f.replaced,['#/b']);assert.equal(f.location.hash,'#/b');assert.deepEqual(f.focuses,['#/b']);
 }
});
test('仍存在的章节不改URL，独立导出不执行服务焦点规范化',async()=>{
 const f=fixture({service:true,hash:'#/b/existing',existingAnchor:'existing'}),mounted=f.api.mount('b','existing');f.pending[0].resolve('# b\n正文');await mounted;
 assert.deepEqual(f.replaced,[]);assert.deepEqual(f.focuses,['#/b/existing']);
 const standalone=fixture({hash:'#/b/missing'}),loaded=standalone.api.mount('b','missing');standalone.pending[0].resolve('# b\n正文');await loaded;assert.deepEqual(standalone.replaced,[]);
});
test('Markdown下载只持有当前页Blob，切换或重建时回收旧URL',()=>{
 const clear=source.match(/function clearDownload\(\)\{[^\n]*\}/)?.[0],set=source.match(/function setDownload\(doc:Page,markdown:string\)\{[\s\S]*?\n\}/)?.[0];assert.ok(clear&&set);
 const revoked=[],link={removeAttribute(){delete this.href}},bodies=[];
 const api=vm.runInNewContext(stripTypeScriptTypes(`let downloadURL;${clear}\n${set}\n({setDownload,clearDownload})`),{
  $:()=>link,Blob:class{constructor(parts){bodies.push(parts[0])}},URL:{createObjectURL:()=>`blob:${bodies.length}`,revokeObjectURL:url=>revoked.push(url)},
 });
 api.setDownload({title:'a'},'正文a');api.setDownload({title:'b'},'正文b');assert.deepEqual(revoked,['blob:1']);assert.equal(link.href,'blob:2');
 api.clearDownload();assert.deepEqual(revoked,['blob:1','blob:2']);assert.equal(link.href,undefined);
});
test('分类首页找根节点再预取直接子页；不调用递归firstPage',()=>{
 const handler=source.match(/function prefetchChildren\(id:string\)\{[\s\S]*?\n\}/)?.[0];assert.ok(handler);
 assert.match(handler,/roots\.find\(root=>root\.pageId===id\)\|\|pageNodes\.get\(id\)/);assert.doesNotMatch(handler,/firstPage/);
 assert.match(source,/if\(open&&mountedDoc===activeDoc\)prefetch\?\.plan/);
});
