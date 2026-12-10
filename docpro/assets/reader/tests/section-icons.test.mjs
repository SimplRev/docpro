import test from 'node:test';
import assert from 'node:assert/strict';
import {rootIcon} from '../src/icons.ts';
import {sectionIcons} from '../scripts/section-icons.mjs';

test('平铺分类只打包显示的直属项目图标，不加载包装层或其后代图标',async()=>{
 const icons=await sectionIcons([{id:'course',icon:'tabler:book',showChildrenAtRoot:true},{id:'other',icon:'tabler:cpu'}],{
  'content/course/day.md':{icon:'tabler:link'},'content/course/child.md':{icon:'tabler:rocket',parent:'content/course/day.md'},
  'content/course/notes/':{icon:'tabler:files'},'content/course/notes/a.md':{icon:'tabler:star'},
  'content/course/notes/deep/':{icon:'tabler:lock'}
 });
 assert.deepEqual(Object.keys(icons).sort(),['tabler:cpu','tabler:files']);
});

test('离线图按需去重，兼容原有工程、任意轮廓图和实心图',async()=>{
 const names=['devices','topology-star-3','server-2','clipboard-check','lock','activity-heartbeat','archive','book','terminal-2','rocket','filled/star'].map(name=>'tabler:'+name);
 const icons=await sectionIcons([...names,names[0],'brand','tabler:no-such-icon','tabler:../etc/passwd'].map(icon=>({icon})));
 assert.deepEqual(Object.keys(icons).sort(),[...names].sort());
 assert.equal(new Set(Object.values(icons)).size,names.length);
 for(const name of names){
  const svg=Buffer.from(icons[name],'base64').toString();
  assert.match(svg,name.includes('filled/')?/icons-tabler-filled/:/icons-tabler-outline/);
  assert.ok(rootIcon(name,undefined,icons).includes('data:image/svg+xml;base64,'+icons[name]));
 }
 assert.equal(rootIcon('tabler:no-such-icon',undefined,icons),rootIcon('folder'));
 assert.equal(rootIcon('tabler:x',undefined,{'tabler:x':'<bad>'}),rootIcon('folder'));
});
test('未选新图标时保留品牌、语义图标和纯文档图标',()=>{
 assert.equal(rootIcon('brand','brand/favicon.svg'),'<img src="brand/favicon.svg" alt="" aria-hidden="true">');
 assert.match(rootIcon('architecture'),/stroke-width="1.6"/);
 assert.match(rootIcon('folder'),/class="folder-glyph"/);
 assert.match(rootIcon('document'),/M5 3h9/);
 assert.doesNotMatch(rootIcon('tabler:unlisted'),/stroke-width="2"|undefined/);
});
