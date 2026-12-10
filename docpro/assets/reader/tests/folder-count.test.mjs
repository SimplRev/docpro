import test from 'node:test';
import assert from 'node:assert/strict';
import {rootIcon} from '../src/icons.ts';

test('0 到 999 的文件夹图标固定外框和文字中心，显示完整整数',()=>{
 for(let count=0;count<=999;count++){
  const icon=rootIcon('folder',undefined,count);
  assert.match(icon,/viewBox="0 0 24 22"/);
  assert.match(icon,/<text x="12" y="13" text-anchor="middle" dominant-baseline="central"/);
  assert.ok(icon.includes(`font-size="${count<10?12:count<100?11:10}" fill="currentColor"`));
  assert.ok(icon.includes('>'+count+'</text>'));
 }
 assert.match(rootIcon('folder',undefined,1000),/viewBox="0 0 30 22"/);
});
test('计数不会取代文档或自定义图标，品牌缺图时沿用文件夹',()=>{
 for(const type of ['document','research','brand'])assert.doesNotMatch(rootIcon(type,'logo.svg',15),/counted-folder/);
 assert.match(rootIcon('brand',undefined,0),/counted-folder/);
});
