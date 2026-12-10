import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fitPaneWidths,readPanePreferences,paneLimits,isSidebarDrawer} from '../src/pane-resize.ts';

test('默认三栏宽度不变；单栏最小和最大值按页面设计限制',()=>{
 assert.deepEqual(fitPaneWidths(1440,{sidebar:300,outline:244},{sidebar:true,outline:true}),{sidebar:300,outline:244});
 assert.deepEqual(fitPaneWidths(1440,{sidebar:0,outline:0},{sidebar:true,outline:true}),{sidebar:240,outline:180});
 assert.deepEqual(fitPaneWidths(1440,{sidebar:9999,outline:9999},{sidebar:true,outline:true}),{sidebar:420,outline:360});
});
test('窄桌面先缩目录再缩导航，保证正文480px而不越过两栏最小值',()=>{
 assert.deepEqual(fitPaneWidths(1001,{sidebar:420,outline:360},{sidebar:true,outline:true}),{sidebar:341,outline:180});
 for(let width=1001;width<=2100;width+=13){
  for(const sidebar of [240,300,420])for(const outline of [180,244,360]){
   const result=fitPaneWidths(width,{sidebar,outline},{sidebar:true,outline:true});
   assert.ok(result.sidebar>=240&&result.sidebar<=420);assert.ok(result.outline>=180&&result.outline<=360);
   assert.ok(width-result.sidebar-result.outline>=paneLimits.contentMin);
  }
 }
});
test('收起栏不占宽度，两栏模式及手机沿用既有断点',()=>{
 assert.deepEqual(fitPaneWidths(800,{sidebar:420,outline:360},{sidebar:true,outline:false}),{sidebar:320,outline:0});
 assert.deepEqual(fitPaneWidths(1100,{sidebar:420,outline:360},{sidebar:false,outline:true}),{sidebar:0,outline:360});
 assert.deepEqual(fitPaneWidths(390,{sidebar:420,outline:360},{sidebar:false,outline:false}),{sidebar:0,outline:0});
});
test('窗口临时变窄不覆盖保存偏好，重新变宽可恢复',()=>{
 const preferred={sidebar:420,outline:360};fitPaneWidths(1001,preferred,{sidebar:true,outline:true});
 assert.deepEqual(preferred,{sidebar:420,outline:360});
 assert.deepEqual(fitPaneWidths(1440,preferred,{sidebar:true,outline:true}),preferred);
});
test('顶部导航不占正文横向宽度，原有宽度偏好不受影响',()=>{
 const preferred={sidebar:420,outline:360};
 const result=fitPaneWidths(1280,preferred,{sidebar:true,outline:true});
 assert.deepEqual(result,preferred);
 assert.ok(1280-result.sidebar-result.outline>=paneLimits.contentMin);
 assert.deepEqual(preferred,{sidebar:420,outline:360});
 assert.deepEqual(fitPaneWidths(390,preferred,{sidebar:false,outline:false}),{sidebar:0,outline:0});
});
test('所有模式统一760抽屉断点，761起左栏常驻且正文至少480',()=>{
 const preferred={sidebar:300,outline:244};
 for(const [width,drawer] of [[760,true],[761,false],[820,false],[864,false],[865,false]]){
  assert.equal(isSidebarDrawer(width),drawer);
  const fitted=fitPaneWidths(width,preferred,{sidebar:!isSidebarDrawer(width),outline:false});
  assert.equal(fitted.sidebar===0,drawer);assert.ok(width-fitted.sidebar>=480);
 }
 assert.deepEqual(preferred,{sidebar:300,outline:244});
 assert.deepEqual(fitPaneWidths(1280,preferred,{sidebar:true,outline:true}),preferred);
});
test('面板可见性统一以760和1000为界，不再扣除全局导航栏宽度',async()=>{
 const source=await fs.readFile(new URL('../src/pane-resize.ts',import.meta.url),'utf8');
 assert.match(source,/sidebar:!isSidebarDrawer\(innerWidth\)/);
 assert.match(source,/outline:innerWidth>1000/);
 assert.doesNotMatch(source,/serviceMode|has-docpro-navigation|reserved|864|1100/);
 const main=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
 assert.match(main,/const compactOutline=\(\)=>matchMedia\('\(max-width: 1000px\)'\)\.matches/);
 assert.doesNotMatch(main,/max-width: (?:864|1100)px/);
});
test('宽度缓存拒绝损坏值和非数值，越界数字限制在有效范围',()=>{
 for(const raw of [null,'','null','[]','broken','{"sidebar":"350","outline":true}','{"sidebar":1e999}'])assert.deepEqual(readPanePreferences(raw),{});
 assert.deepEqual(readPanePreferences('{"sidebar":-100,"outline":9000}'),{sidebar:240,outline:360});
 assert.deepEqual(readPanePreferences('{"sidebar":318,"outline":222,"secret":"ignored"}'),{sidebar:318,outline:222});
});
test('两个独立可聚焦分隔条有方向、名称、关联面板和操作提示',async()=>{
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 for(const pane of ['sidebar','outline']){
  const handle=html.match(new RegExp('<div class="pane-resizer [^>]*id="resize-'+pane+'"[^>]*>'))?.[0];
  assert.ok(handle);for(const attr of ['role="separator"','aria-orientation="vertical"','aria-controls="'+pane+'"','tabindex="0"','aria-describedby="resize-help"'])assert.ok(handle.includes(attr));
 }
 const css=await fs.readFile(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(css,/\.pane-resizer-sidebar::before[^}]*opacity: 0/);
 assert.match(css,/\.pane-resizer-sidebar:focus-visible:not\(\[data-pointer-focused\]\)::before/);
 assert.doesNotMatch(css,/\.pane-resizer(?:-sidebar|-outline)?::after/);
});
