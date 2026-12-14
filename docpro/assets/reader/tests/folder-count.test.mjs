import test from 'node:test';
import assert from 'node:assert/strict';
import {rootIcon} from '../src/icons.ts';
import {renderDocumentTree} from '../src/document-tree-view.ts';

function row(node,open=false){
 const html=renderDocumentTree([node],new Set(open?[node.id]:[]),'logo.svg');
 return html.split('<div class="tree-children"')[0];
}
const page={kind:'document',id:'note',title:'笔记',pageId:'note.md',depth:1,children:[]};
test('文档行始终显示文档图标；仅根级目录可使用主题图标',()=>{
 for(const depth of [0,1,2]){
  for(const children of [[],[page]]){
   const html=row({...page,depth,children,icon:'brand'});
   assert.ok(html.includes(rootIcon('document')));assert.doesNotMatch(html,/<img/);
  }
  const html=row({kind:'folder',id:'folder:notes/',title:'目录',depth,children:[page],icon:'architecture'});
  assert.ok(html.includes(rootIcon(depth===0?'architecture':'folder')));
 }
 const section=row({kind:'folder',id:'section:guide',title:'指南',pageId:'guide/index.md',depth:0,children:[page],icon:'architecture'});
 assert.ok(section.includes(rootIcon('architecture')));
 const file=row({...page,id:'section:notes.md',depth:0});
 assert.ok(file.includes(rootIcon('document')));assert.doesNotMatch(file,/folder-link/);
});
test('带主题图标的目录、品牌目录和带子页的文档都在名称后显示直属计数',()=>{
 const children=[{...page,children:[page]}];
 for(const icon of ['folder','architecture','brand','document']){
  for(const open of [false,true]){
   const html=row({kind:icon==='document'?'document':'folder',id:'parent',pageId:icon==='document'?'parent.md':undefined,title:'上级',depth:0,children,icon},open);
   assert.ok(html.includes(rootIcon(icon,'logo.svg')));
   assert.match(html,/<span class="doc-label">上级<\/span><span class="doc-count" aria-hidden="true">1<\/span>/);
   assert.match(html,/aria-description="1 个直属条目"/);
   assert.doesNotMatch(html,/<text\b/);
  }
 }
});
test('空目录显示零，三位数不截断，普通文档不显示零',()=>{
 for(const count of [0,9,10,99,100,999]){
  const html=row({kind:'folder',id:'folder',title:'目录',icon:'folder',children:Array(count).fill(page),depth:0});
  assert.ok(html.includes('class="doc-count" aria-hidden="true">'+count+'</span>'));
 }
 assert.doesNotMatch(row(page),/class="doc-count"|个直属条目/);
});
