import test from 'node:test';
import assert from 'node:assert/strict';
import {bookmarkRoute,initialOffset,historyOffset} from '../src/bookmark.ts';

test('旧书签只跟随一次已发布的正文映射，保留章节',()=>{
 const route=hash=>bookmarkRoute(hash,'home',new Map([['new',1],['live',1]]),
  {'a/b':'new',chain:'a/b',live:'new',image:'photo.png', '':'new'});
 for(const hash of ['#/a%2Fb/%E7%AB%A0','#doc=a%2Fb&anchor=章'])
  assert.deepEqual(route(hash),{id:'new',anchor:'章'});
 for(const id of ['chain','split','image','toString','','%zz'])
  assert.equal(route('#/'+id).id,'home');
 assert.equal(route('#/live').id,'live');
});

test('刷新时明确章节优先，只有同页无章节才恢复像素位置',()=>{
 const saved={doc:'a',scroll:742};
 assert.equal(initialOffset('a','目标',saved),undefined);
 assert.equal(initialOffset('a','',saved),742);
 assert.equal(initialOffset('b','',saved),undefined);
});

test('返回明确章节时忽略短页截断位置，手动滚动后恢复读者位置',()=>{
 const selected={doc:'d',scroll:0,selectedAnchor:'小节'};
 assert.equal(historyOffset('d','小节',selected),undefined);
 assert.equal(historyOffset('d','小节',{doc:'d',scroll:810}),810);
 assert.equal(historyOffset('d','',selected),0);
 assert.equal(historyOffset('other','小节',selected),undefined);
 assert.equal(historyOffset('d','小节',null),undefined);
});
