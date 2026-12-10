import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {calculateScrollThumb} from '../src/scroll-indicator.ts';

test('三栏共用按可见比例计算的直条，坐标始终留在轨道内',()=>{
 assert.deepEqual(calculateScrollThumb(600,1800,0),{start:0,end:200,scrollable:true});
 assert.deepEqual(calculateScrollThumb(600,1800,600),{start:200,end:400,scrollable:true});
 assert.deepEqual(calculateScrollThumb(600,1800,1200),{start:400,end:600,scrollable:true});
 for(const position of [0,240,600,960,1200]){
  const thumb=calculateScrollThumb(600,1800,position);
  assert.equal(thumb.end-thumb.start,200);
  assert.ok(thumb.start>=0&&thumb.end<=600);
 }
});
test('最小条长保持48px，极短轨道仍有边界',()=>{
 assert.deepEqual(calculateScrollThumb(600,60000,59400),{start:552,end:600,scrollable:true});
 assert.deepEqual(calculateScrollThumb(10,1000,990),{start:0,end:10,scrollable:true});
 assert.deepEqual(calculateScrollThumb(10,1000,990,6),{start:4.5,end:5.5,scrollable:true});
});
test('正文槽首尾留6px，比例及总距离稳定',()=>{
 assert.deepEqual(calculateScrollThumb(600,1800,0,6),{start:6,end:202,scrollable:true});
 assert.deepEqual(calculateScrollThumb(600,1800,1200,6),{start:398,end:594,scrollable:true});
});
test('短页不显示滑块；非法尺寸和弹性越界时仍返回有限值',()=>{
 for(const content of [0,300,600,601,Infinity])assert.deepEqual(calculateScrollThumb(600,content,0),{start:0,end:600,scrollable:false});
 for(const size of [0,-10,NaN])assert.deepEqual(calculateScrollThumb(size,1800,20),{start:0,end:0,scrollable:false});
 for(const position of [-100,NaN,Infinity])assert.equal(calculateScrollThumb(600,1800,position).start,0);
 assert.equal(calculateScrollThumb(600,1800,99999).end,600);
});

const source=await fs.readFile(new URL('../src/scroll-indicator.ts',import.meta.url),'utf8');
function fixture({sameContent=false}={}){
 const frames=[],events={},observers={},observed=[],values={};let visible=true;
 const rects=()=>visible?[{}]:[];
 const scroller={clientHeight:600,clientTop:0,scrollHeight:1800,scrollTop:0,getClientRects:rects,getBoundingClientRect:()=>({top:120}),addEventListener:(name,fn,options)=>{events[name]=fn;assert.deepEqual(options.passive,true)}};
 const indicator={dataset:{},getClientRects:rects,getBoundingClientRect:()=>({top:64}),style:{setProperty:(key,value)=>values[key]=value}};
 const content=sameContent?scroller:{};
 const bind=vm.runInNewContext(stripTypeScriptTypes(source.replaceAll('export ',''))+';bindScrollIndicator',{
  requestAnimationFrame:fn=>{frames.push(fn);return frames.length},
  window:{addEventListener:(name,fn)=>events['window-'+name]=fn},
  ResizeObserver:class{constructor(fn){observers.resize=fn}observe(el){observed.push(el)}},
  MutationObserver:class{constructor(fn){observers.mutation=fn}observe(el,options){assert.equal(el,content);assert.equal(options.attributes,undefined);assert.equal(options.childList,true);assert.equal(options.characterData,true);assert.equal(options.subtree,true)}},
 });
 bind(scroller,indicator,content);
 return {scroller,indicator,content,frames,events,observers,observed,values,setVisible:value=>visible=value,flush:()=>{while(frames.length)frames.shift()()}};
}
function assertThumbStyle(f){
 const expected=calculateScrollThumb(f.scroller.clientHeight,f.scroller.scrollHeight,f.scroller.scrollTop);
 for(const key of ['start','end'])assert.equal(parseFloat(f.values['--scroll-'+key]),56+expected[key]);
 assert.equal(f.values['--scroll-track-start'],'56px');
 assert.equal(parseFloat(f.values['--scroll-track-end']),56+f.scroller.clientHeight);
 assert.equal(f.indicator.dataset.scrollable,String(expected.scrollable));
}
test('滚动指示器绑定真实轨道，滚动事件合帧且不接管滚动',()=>{
 const f=fixture();assertThumbStyle(f);
 f.scroller.scrollTop=600;f.events.scroll();f.events.scroll();f.events.scroll();assert.equal(f.frames.length,1);
 f.flush();assertThumbStyle(f);assert.equal(f.scroller.scrollTop,600);
 f.scroller.scrollTop=1200;f.events.scroll();f.flush();assertThumbStyle(f);
 assert.deepEqual(Object.keys(f.events).sort(),['scroll','window-resize']);
});
test('内容或尺寸变化、隐藏和恢复都会重新计算，重复观察目标去重',()=>{
 const f=fixture({sameContent:true});assert.equal(f.observed.length,2);
 f.scroller.scrollHeight=3600;f.observers.mutation();f.flush();assertThumbStyle(f);
 f.scroller.clientHeight=300;f.observers.resize();f.flush();assertThumbStyle(f);
 f.setVisible(false);f.observers.resize();f.flush();assert.equal(f.indicator.dataset.scrollable,'false');
 for(const key of ['start','end','track-start','track-end'])assert.equal(f.values['--scroll-'+key],'0px');
 f.setVisible(true);f.observers.resize();f.flush();assertThumbStyle(f);
 f.scroller.scrollHeight=300;f.events['window-resize']();f.flush();assertThumbStyle(f);
});

function controlsFixture({reduced=false,inset=0}={}){
 let now=0,nextFrame=0,position=0;const frames=new Map(),observers={};
 const target=()=>{const events={};return {events,addEventListener:(type,listener)=>{(events[type]??=[]).push(listener)},emit(type,event={}){for(const listener of events[type]||[])listener(event)},dispatchEvent(event){this.emit(event.type,event);return true}}};
 const win=target(),doc=target(),scroller=Object.assign(target(),{id:'document-scroll',clientHeight:600,clientTop:0,scrollHeight:1800,getClientRects:()=>[{}],getBoundingClientRect:()=>({top:120})});
 Object.defineProperty(scroller,'scrollTop',{get:()=>position,set:value=>{position=Math.min(scroller.scrollHeight-scroller.clientHeight,Math.max(0,value));scroller.emit('scroll')}});
 const attrs={},values={},captures=new Set();
 const indicator=Object.assign(target(),{dataset:{},getClientRects:()=>[{}],getBoundingClientRect:()=>({top:120}),style:{setProperty:(key,value)=>values[key]=value},setAttribute:(key,value)=>attrs[key]=value,removeAttribute:key=>delete attrs[key],focus:()=>{},setPointerCapture:id=>captures.add(id),hasPointerCapture:id=>captures.has(id),releasePointerCapture:id=>captures.delete(id)});
 attrs['aria-hidden']='true';
 const bind=vm.runInNewContext(stripTypeScriptTypes(source.replaceAll('export ',''))+';bindScrollIndicator',{
  Event,performance:{now:()=>now},matchMedia:()=>({matches:reduced}),window:win,document:doc,
  requestAnimationFrame:fn=>{frames.set(++nextFrame,fn);return nextFrame},cancelAnimationFrame:id=>frames.delete(id),
  ResizeObserver:class{constructor(fn){observers.resize=fn}observe(){}},MutationObserver:class{constructor(fn){observers.mutation=fn}observe(){}},
 });
 bind(scroller,indicator,{},true,'正文滚动位置',inset);
 const tick=time=>{now=time;const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(now))};
 const pointer=(type,y,extra={})=>{const event={button:0,pointerId:1,clientY:y+120,preventDefault(){this.prevented=true},...extra};indicator.emit(type,event);return event};
 const key=name=>{const event={key:name,shiftKey:false,preventDefault(){this.prevented=true}};doc.emit('keydown',event);indicator.emit('keydown',event);return event};
 return {scroller,indicator,attrs,values,captures,frames,observers,doc,win,tick,pointer,key};
}
test('正文滑槽提供键盘与ARIA状态，不溢出时移出Tab顺序且忽略输入',()=>{
 const f=controlsFixture();assert.equal(f.attrs.role,'scrollbar');assert.equal(f.attrs['aria-hidden'],undefined);assert.equal(f.attrs['aria-controls'],'document-scroll');
 assert.equal(f.attrs['aria-orientation'],'vertical');assert.equal(f.attrs['aria-valuemin'],'0');assert.equal(f.attrs['aria-valuemax'],'1200');assert.equal(f.indicator.tabIndex,0);
 assert.equal(f.values['--scroll-start'],'0px');assert.equal(f.values['--scroll-end'],'200px');
 f.scroller.scrollTop=240;f.tick(0);assert.equal(f.attrs['aria-valuenow'],'240');
 f.scroller.scrollHeight=600;f.scroller.scrollTop=0;f.observers.resize();f.tick(10);
 assert.equal(f.indicator.tabIndex,-1);assert.equal(f.attrs['aria-disabled'],'true');assert.equal(f.attrs['aria-valuemax'],'0');
 assert.equal(f.pointer('pointerdown',200).prevented,undefined);assert.equal(f.key('End').prevented,undefined);assert.equal(f.frames.size,0);
});
test('点击轨道先加速再减速，200ms准确抵达目标并发出手动滚动意图',()=>{
 const f=controlsFixture();let intents=0;f.scroller.addEventListener('docpro:scrollintent',()=>intents++);
 f.pointer('pointerdown',600);assert.equal(f.indicator.dataset.dragging,'');
 f.pointer('pointerup',600);assert.equal(f.scroller.scrollTop,0);assert.equal(intents,1);
 f.tick(50);assert.equal(f.scroller.scrollTop,75);
 f.tick(100);assert.equal(f.scroller.scrollTop,600);
 f.tick(150);assert.equal(f.scroller.scrollTop,1125);
 f.tick(199);assert.ok(f.scroller.scrollTop<1200);
 f.tick(200);assert.equal(f.scroller.scrollTop,1200);
 f.tick(300);assert.equal(f.scroller.scrollTop,1200);assert.equal(f.frames.size,0);
 assert.equal(f.indicator.dataset.dragging,undefined);assert.equal(f.captures.size,0);
});
test('抓住直条拖动保留中心偏移，按可移动距离映射并抵达上下端',()=>{
 const f=controlsFixture();f.scroller.scrollTop=600;f.tick(0);
 f.pointer('pointerdown',340);assert.equal(f.captures.has(1),true);assert.equal(f.indicator.dataset.dragging,'');
 f.pointer('pointermove',342);assert.equal(f.scroller.scrollTop,600);
 f.pointer('pointermove',400);assert.equal(f.scroller.scrollTop,780);
 f.pointer('pointermove',1000);assert.equal(f.scroller.scrollTop,1200);
 f.pointer('pointermove',-100);assert.equal(f.scroller.scrollTop,0);
 f.pointer('pointercancel',0);f.pointer('pointermove',500);assert.equal(f.scroller.scrollTop,0);assert.equal(f.captures.size,0);
});
test('轨道点击把直条中心滑到点击位置，最小条长仍使用实际可移动距离',()=>{
 const f=controlsFixture({reduced:true});
 f.pointer('pointerdown',400);f.pointer('pointerup',400);f.tick(0);
 assert.equal(f.scroller.scrollTop,900);assert.equal(f.values['--scroll-start'],'300px');
 f.scroller.scrollHeight=60000;f.scroller.scrollTop=0;f.observers.resize();f.tick(0);
 f.pointer('pointerdown',300);f.pointer('pointerup',300);f.tick(0);
 assert.equal(f.scroller.scrollTop,29700);assert.equal(f.values['--scroll-start'],'276px');assert.equal(f.values['--scroll-end'],'324px');
 f.pointer('pointerdown',310);f.pointer('pointermove',586);f.pointer('pointerup',586);f.tick(0);
 assert.equal(f.scroller.scrollTop,59400);assert.equal(f.values['--scroll-end'],'600px');
 f.pointer('pointerdown',586);f.pointer('pointermove',34);f.pointer('pointerup',34);f.tick(0);
 assert.equal(f.scroller.scrollTop,0);assert.equal(f.values['--scroll-start'],'0px');
});
test('轨道按下后拖动立即接管动画，滚轮和新导航不会被旧动画夺回位置',()=>{
 const f=controlsFixture();f.pointer('pointerdown',600);f.tick(100);assert.ok(f.scroller.scrollTop>0);
 f.pointer('pointermove',300);assert.equal(f.scroller.scrollTop,600);f.tick(400);assert.equal(f.scroller.scrollTop,600);
 f.pointer('pointerup',300);f.key('Home');f.tick(500);assert.ok(f.scroller.scrollTop<600);
 f.scroller.emit('wheel');f.scroller.scrollTop=345;f.tick(900);assert.equal(f.scroller.scrollTop,345);
 f.key('End');f.tick(1000);f.scroller.emit('docpro:navigate');f.scroller.scrollTop=123;f.tick(1500);assert.equal(f.scroller.scrollTop,123);
});
test('减少动态效果时立即定位，键盘Home/End/Page与滑槽滚轮仍可用',()=>{
 const f=controlsFixture({reduced:true});f.pointer('pointerdown',600);f.pointer('pointerup',600);assert.equal(f.scroller.scrollTop,1200);
 assert.equal(f.key('Home').prevented,true);assert.equal(f.scroller.scrollTop,0);
 f.key('PageDown');assert.equal(f.scroller.scrollTop,510);f.key('ArrowUp');assert.equal(f.scroller.scrollTop,470);
 let prevented=false;f.indicator.emit('wheel',{deltaY:2,deltaMode:1,preventDefault:()=>prevented=true});assert.equal(f.scroller.scrollTop,502);assert.equal(prevented,true);
 f.key('End');assert.equal(f.scroller.scrollTop,1200);
});
test('其他指针键忽略，外部点击、触摸、键盘和窗口变化打断滑动',()=>{
 const f=controlsFixture();assert.equal(f.pointer('pointerdown',600,{button:2}).prevented,undefined);
 for(const cancel of [()=>f.doc.emit('pointerdown'),()=>f.scroller.emit('touchstart'),()=>f.doc.emit('keydown'),()=>f.win.emit('resize')]){
  f.scroller.scrollTop=0;f.pointer('pointerdown',600);f.pointer('pointerup',600);cancel();f.tick(1000);assert.equal(f.scroller.scrollTop,0);
 }
 f.pointer('pointerdown',600);f.pointer('lostpointercapture',600);f.tick(2000);assert.equal(f.scroller.scrollTop,0);assert.equal(f.indicator.dataset.dragging,undefined);
});

test('带首尾留白的正文槽仍可点击到上下尽头并准确贴轨',()=>{
 const f=controlsFixture({reduced:true,inset:6});
 f.pointer('pointerdown',600);f.pointer('pointerup',600);f.tick(0);
 assert.equal(f.scroller.scrollTop,1200);assert.equal(f.values['--scroll-end'],'594px');
 f.pointer('pointerdown',0);f.pointer('pointerup',0);f.tick(0);
 assert.equal(f.scroller.scrollTop,0);assert.equal(f.values['--scroll-start'],'6px');
});
