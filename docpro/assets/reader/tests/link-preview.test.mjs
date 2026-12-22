import test from 'node:test';
import assert from 'node:assert/strict';
import {assignHeadings,nextSection} from '../src/reader-headings.ts';
import {linkLine,placePreview,crossingGap} from '../src/preview-placement.ts';

const box=(left,top,right,bottom)=>({left,top,right,bottom});
const view=box(544,80,1440,900),column=box(620,80,1300,900);
const line=box(714,320,800,345);

test('空标题、重名与手写锚点共用正文编号规则',()=>{
 const headings=['A / B','重试','重试','?','指定'].map(textContent=>({textContent,tagName:'H2',id:''}));
 headings.at(-1).id='original';
 assignHeadings({querySelectorAll:()=>headings},{id:'guide'},'home',true);
 assert.deepEqual(headings.map(h=>h.id),['a-b','重试','重试-1','section-3','original']);
});
test('读完所有子节，遇到同级或上级标题为止，末节一直到文尾',()=>{
 const headings=[1,2,3,4,3,2,4,1,2].map(n=>({tagName:'H'+n}));
 for(const [start,stop] of [[0,7],[1,5],[2,4],[3,4],[4,5],[5,7],[6,7]]){
  assert.equal(nextSection(headings,start),headings[stop]);
 }
 assert.equal(nextSection(headings,7),undefined);
 assert.equal(nextSection(headings,8),undefined);
});
test('换行后跟随实际指向的那一行，键盘定位首个可见行',()=>{
 const last=box(600,352,738,375),lines=[box(100,2,700,55),line,last];
 assert.equal(linkLine(lines,view),line);
 assert.equal(linkLine(lines,view,{x:620,y:361}),last);
 assert.equal(linkLine([lines[0]],view),undefined);
});
test('目录不计入空白，优先贴近触发行下方，右端避让边缘',()=>{
 const left=placePreview(view,column,box(627,320,765,345),448,360);
 assert.equal(left.top,355);assert(left.left>=556);
 const right=placePreview(view,column,box(1230,320,1280,345),448,360);
 assert.equal(right.left+448,1428);
});
test('底部翻转，狭窄窗口就地缩短，不足阅读空间就收起',()=>{
 const high=placePreview(view,column,box(728,843,800,866),448,330);
 assert.equal(high.top+330,833);
 const narrow=box(0,88,390,700),mid=box(15,395,95,425);
 const pos=placePreview(narrow,narrow,mid,366,440);
 assert.equal(pos.left,12);assert.equal(pos.top,100);assert.equal(pos.maxHeight,285);
 const tiny=box(0,302,390,490);
 assert.equal(placePreview(tiny,tiny,mid,366,440),undefined);
});
test('仅在真正宽阔的页边放置侧窗',()=>{
 const wide=box(0,0,2020,900),side=placePreview(wide,column,box(1240,320,1290,345),448,260);
 assert.equal(side.left,1310);
 assert.equal(placePreview(wide,column,box(920,320,995,345),448,260).top,355);
});
test('从上、下或侧方斜着移入浮窗时跨缝保持，远离则关闭',()=>{
 const down=box(694,355,1142,700);
 assert(crossingGap(line,down,{x:844,y:350}));
 assert(!crossingGap(line,down,{x:300,y:350}));
 assert(!crossingGap(line,down,{x:820,y:280}));
 assert(crossingGap(line,box(600,90,1000,310),{x:670,y:315}));
 assert(crossingGap(line,box(810,270,1300,620),{x:806,y:380}));
});
