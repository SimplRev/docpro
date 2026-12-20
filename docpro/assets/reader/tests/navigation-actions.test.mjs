import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';

// 运行实际处理器，不复制一份定位算法；页面集成另由真实浏览器验证。
const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
const handler=source.match(/function locateCurrentDocument\(\)\{[\s\S]*?\n\}/)?.[0];
assert.ok(handler,'找不到实际定位处理器');
function fixture({target=true,top=450,bottom=485}={}){
 const root={id:'root'},folder={id:'folder',parent:root},node={id:'current',parent:folder};
 const expanded=new Set(['unrelated']),search={value:'旧搜索'},calls=[];
 const link={getBoundingClientRect:()=>({top,bottom}),focus:options=>calls.push(['focus',options.preventScroll])};
 const nav={scrollTop:30,getBoundingClientRect:()=>({top:100,bottom:400}),querySelector:selector=>{assert.equal(selector,'.doc-link[aria-current="page"]');return link}};
 const locate=vm.runInNewContext(stripTypeScriptTypes(handler)+';locateCurrentDocument',{
  activeDoc:target?'current':'home',pageNodes:new Map([['current',node]]),expanded,search,
  $:id=>{assert.equal(id,'wiki-nav');return nav},renderNav:()=>calls.push(['render']),persist:()=>calls.push(['persist']),
 });
 return {locate,expanded,search,calls,nav};
}
test('定位实际处理器展开全部父级并保留其他展开项，清搜索后聚焦当前文档',()=>{
 const f=fixture();f.locate();
 assert.deepEqual([...f.expanded],['unrelated','folder','root']);assert.equal(f.search.value,'');
 assert.deepEqual(f.calls,[['render'],['persist'],['focus',true]]);
});
test('定位仅调整目录滚动，将屏外目标移入视野',()=>{
 const f=fixture();f.locate();assert.equal(f.nav.scrollTop,247.5);
 const above=fixture({top:20,bottom:55});above.locate();assert.equal(above.nav.scrollTop,-182.5);
});
test('目标已经完整可见时不扰动目录滚动',()=>{
 const f=fixture({top:140,bottom:175});f.locate();assert.equal(f.nav.scrollTop,30);
});
test('首页或无目录目标时无副作用；定位不调用导航或正文操作',()=>{
 const f=fixture({target:false});f.locate();assert.equal(f.search.value,'旧搜索');assert.deepEqual(f.calls,[]);
 assert.doesNotMatch(handler,/navigate\(|mount\(|history\.|scroller\.|article\./);
});
test('定位是有名称的独立按钮，主页图标与文字共用一个按钮',async()=>{
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 const home=html.match(/<button[^>]*id="go-home"[^>]*>[\s\S]*?<\/button>/)?.[0];
 assert.match(home,/href="#i-home"/);assert.match(home,/class="brand-name">项目文档/);
 assert.equal((html.match(/id="go-home"/g)||[]).length,1);
 assert.match(html,/<button[^>]*id="locate-document"[^>]*aria-label="定位当前文档"[^>]*aria-controls="wiki-nav"/);
 assert.match(source,/\$\('locate-document'\)\.onclick=[^}]+step\(locateCurrentDocument,/);
 const css=await fs.readFile(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(css,/\.icon-button\.home-link\s*\{[^}]*width: auto/);
});
test('章节滑块和横向分栏是相邻、互不遮挡的命中区，视觉上只保留一条边线',async()=>{
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/<aside class="outline"[\s\S]*class="pane-resizer pane-resizer-outline" id="resize-outline"[^>]*role="separator"[^>]*><\/div>\s*<span class="scroll-indicator outline-scroll-indicator" id="outline-scroll-indicator"/);
 assert.match(source,/bindScrollIndicator\(\$\('outline-nav'\),\$\('outline-scroll-indicator'\),\$\('outline-nav'\),true,'章节目录滚动位置'\)/);
 const css=await fs.readFile(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(css,/\.pane-resizer-outline \{ right: -6px; width: 6px;/);
 assert.match(css,/\.outline-scroll-indicator::before \{ left: auto; right: 0;/);
 assert.match(css,/\.outline-scroll-indicator::after \{[^}]*right: -1px; width: 1px;/);
 assert.match(css,/\.outline-scroll-indicator\[data-interactive\]\[data-scrollable="true"\],/);
});
test('共享圆角滑块；正文15px窄槽贴右且只有内侧边线，保留较宽命中区',async()=>{
 const css=await fs.readFile(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(css,/\.scroll-indicator::before \{[^}]*width: var\(--thumb-width\)[^}]*border-radius: 4px/);
 const track=css.match(/\.document-scroll-indicator::after \{[^}]*\}/)?.[0];
 assert.match(track,/right: 0; width: 15px[^}]*border-inline-start: 1px/);
 assert.doesNotMatch(track,/border-inline-end|border-right/);
 assert.match(css,/\.document-scroll-indicator::before \{ left: auto; right: 4px;/);
 assert.match(css,/\.document-scroll-indicator \{[^}]*width: 22px/);
 assert.match(css,/\.document-scroll-indicator\[data-interactive\]\[data-scrollable="true"\] \{ pointer-events: auto; cursor: default/);
 assert.match(source,/bindScrollIndicator\(scroller,\$\('document-scroll-indicator'\),article,true,'正文滚动位置',6\)/);
 assert.doesNotMatch(css,/--spindle-/);
});
