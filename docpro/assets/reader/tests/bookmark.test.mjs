import test from 'node:test';
import assert from 'node:assert/strict';
import {bookmarkRoute} from '../src/bookmark.ts';

test('旧书签只跟随一次已发布的正文映射，保留章节',()=>{
 const route=hash=>bookmarkRoute(hash,'home',new Map([['new',1],['live',1]]),
  {'a/b':'new',chain:'a/b',live:'new',image:'photo.png', '':'new'});
 for(const hash of ['#/a%2Fb/%E7%AB%A0','#doc=a%2Fb&anchor=章'])
  assert.deepEqual(route(hash),{id:'new',anchor:'章'});
 for(const id of ['chain','split','image','toString','','%zz'])
  assert.equal(route('#/'+id).id,'home');
 assert.equal(route('#/live').id,'live');
});
