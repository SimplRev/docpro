import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {bindBackToTop} from '../src/back-to-top.ts';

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
 const menu=html.match(/<div class="reader-menu"[^>]*>([\s\S]*?)<\/div>/)?.[1];
 assert.ok(menu);
 assert.equal((menu.match(/<(?:a|button)\b/g)||[]).length,3);
 assert.match(menu,/id="download-markdown" download>下载 Markdown/);
 assert.match(menu,/id="open-content"[^>]* hidden>打开 content 文件夹/);
 assert.match(menu,/id="open-typora"[^>]* hidden>在 Typora 中打开/);
 assert.doesNotMatch(html,/id="(?:lock|scroll-top|menu-notes)"|锁定手册/);
 assert.match(html,/<button class="back-to-top"[^>]*aria-label="回到顶部"[^>]* hidden>/);
 const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\$\('(?:lock|scroll-top|menu-notes)'\)/);
 assert.match(source,/updateBackToTop\(\);savePosition\(\)/);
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
