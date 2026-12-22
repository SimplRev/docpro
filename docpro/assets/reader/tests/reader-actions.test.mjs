import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {bindBackToTop} from '../src/back-to-top.ts';
import {bindArticleFontSize} from '../src/article-font-size.ts';

function fixture({top=0,reduced=false}={}){
 const events=new Map(),calls=[];
 const document={activeElement:null,defaultView:{matchMedia:()=>({matches:reduced})}};
 const article={focus(options){document.activeElement=article;calls.push({focus:options})}};
 const button={hidden:true,ownerDocument:document};
 const scroller={scrollTop:top,addEventListener(name,fn,options){events.set(name,fn);assert.equal(options.passive,true)},scrollTo(options){calls.push(options);if(options.behavior==='instant')this.scrollTop=options.top}};
 const update=bindBackToTop(button,scroller,article);
 return {button,scroller,article,document,calls,update,scroll:top=>{scroller.scrollTop=top;events.get('scroll')()}};
}

test('文档操作保留下载，本地目录及Typora操作默认隐藏，移除锁定与旧菜单入口',async()=>{
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 const menu=html.match(/<div class="reader-menu"[^>]*>([\s\S]*?typora-status[^>]*><\/span>[\s\S]*?)\s*<\/div>/)?.[1];
 assert.ok(menu);
 assert.equal((menu.match(/<(?:a|button)\b/g)||[]).length,7);
 assert.deepEqual([...menu.matchAll(/<button id="font-(\w+)"[^>]*aria-label="[^"]+"[^>]*><svg/g)].map(m=>m[1]),['smaller','larger']);
 assert.match(menu,/id="download-markdown" download>下载 Markdown/);
 assert.match(menu,/id="open-content"[^>]* hidden>打开 content 文件夹/);
 assert.match(menu,/id="open-typora"[^>]* hidden>在 Typora 中打开/);
 assert.doesNotMatch(html,/id="(?:lock|scroll-top|menu-notes)"|锁定手册/);
 assert.match(html,/<button class="back-to-top"[^>]*aria-label="回到顶部"[^>]* hidden>/);
 const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\$\('(?:lock|scroll-top|menu-notes)'\)/);
 assert.match(source,/updateBackToTop\(\);savePosition\(\)/);
});

function fontControls(storage=new Map(),blocked=false){
 const view={get localStorage(){
  if(blocked)throw new Error('unavailable');
  return {getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
 }};
 const controls={'#font-smaller':{},'#font-reset':{setAttribute(k,v){this[k]=v}},'#font-larger':{},'[role="status"]':{}};
 const style=new Map();
 const article={ownerDocument:{defaultView:view},style:{setProperty:(key,value)=>style.set(key,value)}};
 let steps=0;
 const control=bindArticleFontSize({querySelector:id=>controls[id]},article,()=>{},apply=>{steps++;apply()});
 return {control,steps:()=>steps,status:controls['[role="status"]'],size:()=>{
  assert.equal(style.get('--article-size'),control.size+'px');
  return Number(style.get('--article-scale'))*16;
 },smaller:controls['#font-smaller'],reset:controls['#font-reset'],larger:controls['#font-larger']};
}

test('正文字号逐级调整，跨页保留，到界禁用，重置只清除字号',()=>{
 const storage=new Map([['other','keep']]),f=fontControls(storage);
 assert.equal(f.size(),16);
 f.larger.onclick();assert.equal(f.size(),17);
 assert.equal(fontControls(storage).size(),17);
 for(let i=0;i<12;i++)f.larger.onclick();
 assert.equal(f.size(),24);assert.ok(f.larger.disabled);
 for(let i=0;i<15;i++)f.smaller.onclick();
 assert.equal(f.size(),12);assert.ok(f.smaller.disabled);assert.ok(!f.larger.disabled);
 f.reset.onclick();assert.equal(f.size(),16);assert.ok(!f.smaller.disabled);
 assert.deepEqual([...storage],[['other','keep']]);
});

test('无效偏好回退到默认值，浏览器拒绝存储时仍能调整和重置',()=>{
 for(const value of ['0','-12','25','NaN','17.5']){
  assert.equal(fontControls(new Map([['docpro:article-font-size',value]])).size(),16);
 }
 const f=fontControls(undefined,true);
 f.smaller.onclick();assert.equal(f.size(),15);
 f.reset.onclick();assert.equal(f.size(),16);
});

test('顶部及负向弹性滚动隐藏，正文向下滚动后显示，恢复文档位置立即同步',()=>{
 const f=fixture();assert.equal(f.button.hidden,true);
 f.scroll(-3);assert.equal(f.button.hidden,true);
 f.scroll(.5);assert.equal(f.button.hidden,false);
 f.scroll(720);assert.equal(f.button.hidden,false);
 f.scroller.scrollTop=0;f.update();assert.equal(f.button.hidden,true);
 assert.equal(fixture({top:360}).button.hidden,false);
});

test('回顶只平滑滚动正文并将焦点还给正文，滚动到0后隐藏',()=>{
 const f=fixture({top:500});f.document.activeElement=f.button;f.button.onclick();
 assert.equal(f.document.activeElement,f.article);
 assert.deepEqual(f.calls,[{focus:{preventScroll:true}},{top:0,behavior:'smooth'}]);
 assert.equal(f.button.hidden,false);
 f.scroll(0);assert.equal(f.button.hidden,true);
});

test('减少动态效果时立即回顶；其他滚动回顶也不将焦点留在隐藏控件',()=>{
 const f=fixture({top:500,reduced:true});f.button.onclick();
 assert.deepEqual(f.calls.at(-1),{top:0,behavior:'instant'});assert.equal(f.button.hidden,true);
 f.scroll(300);f.document.activeElement=f.button;f.scroll(0);
 assert.equal(f.document.activeElement,f.article);assert.equal(f.button.hidden,true);
});

test('reset label never follows the current size, replay changes only the preference without an extra step',()=>{
 const storage=new Map([['docpro:article-font-size','19'],['other','keep']]),f=fontControls(storage);
 assert.equal(f.size(),19);
 assert.equal(f.reset.textContent,'16px');
 assert.equal(f.reset['aria-label'],'恢复字号到 16px');
 assert.match(f.reset.title,/当前 19px/);
 f.reset.onclick();f.reset.onclick();
 assert.equal(f.size(),16);assert.equal(f.steps(),1);
 assert.equal(f.status.textContent,'正文字号 16 像素');
 f.control.restore(19);assert.equal(f.size(),19);
 assert.equal(fontControls(storage).size(),19);
 f.control.restore(16);f.control.restore(5);f.control.restore(17.5);
 assert.equal(f.size(),16);assert.equal(f.steps(),1);
 assert.deepEqual([...storage],[['other','keep']]);
});

test('only the final more-menu action resets all labels, the original toolbar keeps native context clicks',async()=>{
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 const menu=html.slice(html.indexOf('id="reader-menu"'),html.indexOf('</header>')).trim();
 assert.equal(html.split('重置所有标签').length,2);
 assert.match(menu,/id="typora-status"[^>]*><\/span>\s*<hr>\s*<button id="reset-labels" type="button"[^>]* disabled>重置所有标签<\/button>\s*<\/div>$/);
 const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
 assert.doesNotMatch(source,/labelGroup\.(?:oncontextmenu|onpointerdown|onkeydown|addEventListener)/);
 assert.doesNotMatch(html.slice(html.indexOf('id="document-labels"'),html.indexOf('id="more-actions"')),/aria-haspopup|aria-keyshortcuts/);
});
