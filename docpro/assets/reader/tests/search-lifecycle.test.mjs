import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';

const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
const build=source.match(/function buildSearchIndex\(\)\{[\s\S]*?\n\}/)?.[0];
const searchHandler=source.match(/function renderSearch\(\):boolean\{[\s\S]*?\n\}/)?.[0];
assert.ok(build&&searchHandler);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const pending=[],queries=[],controllers=[],search={value:''};
 const status={hidden:true,textContent:''};
 const nav={innerHTML:'',attributes:new Map(),replaceChildren(){this.innerHTML=''},setAttribute(key,value){this.attributes.set(key,value)},removeAttribute(key){this.attributes.delete(key)}};
 const context={AbortController:class extends AbortController{constructor(){super();controllers.push(this)}},search,payload:{},labels:{filter:{name:"all"}},docs:new Map(),pageNodes:new Map(),$:id=>id==='wiki-nav'?nav:status,
  pageStore:{loadSearch:()=>new Promise((resolve,reject)=>pending.push({signal:controllers.at(-1).signal,resolve,reject}))},
  createTextSearchIndex:sources=>sources,
  searchDocuments:(_index,query)=>{queries.push(query);return {terms:[],total:0,matches:[]}},
 };
 const render=vm.runInNewContext(stripTypeScriptTypes(`let searchIndex:unknown,searchController:AbortController|undefined;\n${build}\n${searchHandler}\nfunction renderNav(){if(!renderSearch())$('search-status').hidden=true}\nrenderSearch`),context);
 return {render,pending,queries,search,status,nav};
}

test('启动只建目录，不扫描全文；输入首个关键词才启动索引',()=>{
 const start=source.match(/async function start\(value:Payload\)\{[\s\S]*?\n\}/)?.[0];
 assert.ok(start);assert.doesNotMatch(start,/buildSearchIndex\(/);
 assert.match(build,/pageStore\.loadSearch\(\)/);assert.doesNotMatch(build,/pageStore\.load\(|page\.markdown/);
 const f=fixture();assert.equal(f.render(),false);assert.equal(f.pending.length,0);
 f.search.value='关键词';assert.equal(f.render(),true);assert.equal(f.pending.length,1);
 assert.equal(f.status.textContent,'正在准备全文搜索…');assert.equal(f.nav.attributes.get('aria-busy'),'true');
});

test('建索引时连续输入不重复启动任务，完成后展示最新查询而非旧查询',async()=>{
 const f=fixture();f.search.value='旧查询';f.render();f.search.value='最新查询';f.render();
 assert.equal(f.pending.length,1);f.pending[0].resolve([]);await tick();
 assert.deepEqual(f.queries,['最新查询']);assert.equal(f.nav.attributes.has('aria-busy'),false);
 f.search.value='下一查询';f.render();assert.equal(f.pending.length,1);
});

test('清空搜索会取消任务，旧任务晚到不能覆盖新任务或目录',async()=>{
 const f=fixture();f.search.value='旧查询';f.render();const old=f.pending[0];
 f.search.value='';assert.equal(f.render(),false);assert.equal(old.signal.aborted,true);
 f.search.value='新查询';f.render();assert.equal(f.pending.length,2);
 old.resolve([]);await tick();assert.deepEqual(f.queries,[]);
 f.pending[1].resolve([]);await tick();assert.deepEqual(f.queries,['新查询']);
});

test('索引错误清除忙碌状态且下次输入能重试',async()=>{
 const f=fixture();f.search.value='查询';f.render();f.pending[0].reject(Error('测试错误'));await tick();
 assert.match(f.status.textContent,/准备失败/);assert.equal(f.nav.attributes.has('aria-busy'),false);
 f.render();assert.equal(f.pending.length,2);
});
