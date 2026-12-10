import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';

const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
const mark=source.match(/function markOutline\(\)\{[\s\S]*?\n\}/)[0];
const release=source.match(/function releaseHeading\(\)\{[^\n]+\}/)[0];
const reveal=source.match(/function revealHeading\(target:HTMLElement\)\{[\s\S]*?\n\}/)[0];
function fixture(){
 const headings=[-300,40,170,290,390,520,650].map(top=>({getClientRects:()=>[{}],getBoundingClientRect:()=>({top})}));
 const links=headings.map(()=>({active:false,attrs:{},classList:{toggle(_name,value){this.owner.active=value}},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}}));
 links.forEach(link=>link.classList.owner=link);
 const api=vm.runInNewContext(stripTypeScriptTypes(`let explicitHeading;${mark}\n${release}\n({markOutline,releaseHeading,choose:index=>explicitHeading=headings[index]})`),{current:{id:'page'},home:'home',headings,outlineLinks:links,scroller:{getBoundingClientRect:()=>({top:0})}});
 return {api,links,selected:()=>links.findIndex(link=>link.active)};
}
test('短文底部标题不能顶齐时，明确点击的章节保持高亮而非视口顶端章节',()=>{
 const f=fixture();f.api.markOutline();assert.equal(f.selected(),1);
 for(const index of [6,4,5,6]){f.api.choose(index);f.api.markOutline();f.api.markOutline();assert.equal(f.selected(),index);assert.equal(f.links[index].attrs['aria-current'],'location')}
 assert.equal(f.links.filter(link=>link.active).length,1);
});
test('手动滚动后释放章节选择，恢复阅读位置计算；过期目标回落到正常位置',()=>{
 const f=fixture();f.api.choose(6);f.api.markOutline();f.api.releaseHeading();assert.equal(f.selected(),1);
 f.api.choose(99);f.api.markOutline();assert.equal(f.selected(),1);
 for(const type of ['wheel','touchmove','docpro:scrollintent'])assert.ok(source.includes(`'${type}'`));
 assert.match(source,/scroller\.addEventListener\('keydown'/);
 assert.match(source,/explicitHeading=headings\.find/);
 assert.match(source,/for\(const pane of \[scroller,\$\('outline-nav'\),wikiNav\]\)pane\.dispatchEvent\(new Event\('docpro:navigate'\)\)/);
});
test('标题恢复暗金文字与轻微呼吸，无底纹；再次选择取消旧动画并尊重减弱动态',()=>{
 for(const reduced of [false,true]){
  let cancelled=0;const calls=[];
  const target={animate:(frames,options)=>{calls.push({frames,options});return {cancel(){cancelled++}}}};
  const run=vm.runInNewContext(stripTypeScriptTypes(`let headingFeedback;${reveal};revealHeading`),{getComputedStyle:()=>({color:'#303136',getPropertyValue:key=>key==='--reader-heading-feedback'?' #867049 ':' rgb(145 122 80 / .18) '}),matchMedia:()=>({matches:reduced})});
  run(target);run(target);assert.equal(cancelled,1);
  const {frames,options}=calls[1];assert.equal(frames[0].color,frames.at(-1).color);assert.equal(frames[1].color,'#867049');assert.equal(options.iterations,undefined);
  assert.ok(frames.every(frame=>!('backgroundColor' in frame)));assert.equal(frames[1].textShadow,reduced?'none':'0 1px 14px rgb(145 122 80 / .18)');assert.equal(options.duration,reduced?320:1100);
 }
});
test('双击正文或留白仅定位目录高亮项；交互控件、关闭目录和已可见项不滚动',()=>{
 assert.match(source,/scroller\.addEventListener\('dblclick',recenterOutline\)/);
 const recenter=source.match(/function recenterOutline\(event:MouseEvent\)\{[\s\S]*?\n\}/)[0];
 const calls=[],article={},scroller={};let rect={top:10,bottom:30};
 const outline={clientHeight:200,clientTop:0,scrollTop:820,getBoundingClientRect:()=>({top:100}),
  querySelector:selector=>{assert.equal(selector,'[aria-current="location"]');return {getBoundingClientRect:()=>rect}},
  dispatchEvent(){},scrollTo:options=>calls.push(options)};
 class Element{constructor(control){this.control=control}closest(){return this.control}}
 const run=vm.runInNewContext(stripTypeScriptTypes(recenter+';recenterOutline'),{$:()=>outline,article,scroller,Element,Event});
 const click={target:new Element(article)};
 run({...click,target:new Element({})});run({...click,defaultPrevented:true});
 outline.clientHeight=0;run(click);outline.clientHeight=200;
 assert.equal(calls.length,0);
 run(click);assert.equal(calls[0].top,640);assert.equal(calls[0].behavior,'instant');
 run({target:new Element(scroller)});assert.equal(calls[1].top,640);
 rect={top:120,bottom:150};run(click);assert.equal(calls.length,2);
});
