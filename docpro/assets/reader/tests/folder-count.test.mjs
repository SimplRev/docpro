import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {rootIcon} from '../src/icons.ts';

const source=readFileSync(new URL('../src/main.ts',import.meta.url),'utf8');
const render=stripTypeScriptTypes(source.slice(source.indexOf('function renderNav()'),source.indexOf('function syncCollapseTree()')));
function row(node,open=false){
 const nav={};
 vm.runInNewContext(render+';renderNav()',{$:()=>nav,roots:[node],expanded:new Set(open?[node.id]:[]),payload:{config:{}},projectMark:'logo.svg',rootIcon,routeURL:()=> '#/',escape:text=>text,renderSearch:()=>false,syncNav(){}});
 return nav.innerHTML.split('<div class="tree-children"')[0];
}
const page={id:'note',title:'笔记',pageId:'note.md',depth:1,children:[]};
test('带主题图标的目录、品牌目录和带子页的文档都在名称后显示直属计数',()=>{
 const children=[{...page,children:[page]}];
 for(const icon of ['folder','architecture','brand','document']){
  for(const open of [false,true]){
   const html=row({id:'parent',pageId:icon==='document'?'parent.md':undefined,title:'上级',depth:0,children,icon},open);
   assert.ok(html.includes(rootIcon(icon,'logo.svg')));
   assert.match(html,/<span class="doc-label">上级<\/span><span class="doc-count" aria-hidden="true">1<\/span>/);
   assert.match(html,/aria-description="1 个直属条目"/);
   assert.doesNotMatch(html,/<text\b/);
  }
 }
});
test('空目录显示零，三位数不截断，普通文档不显示零',()=>{
 for(const count of [0,9,10,99,100,999]){
  const html=row({id:'folder',title:'目录',icon:'folder',children:Array(count).fill(page),depth:0});
  assert.ok(html.includes('class="doc-count" aria-hidden="true">'+count+'</span>'));
 }
 assert.doesNotMatch(row(page),/class="doc-count"|个直属条目/);
});
