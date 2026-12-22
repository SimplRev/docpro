import test from 'node:test';
import assert from 'node:assert/strict';
import {drawPele,renderMermaid} from '../src/mermaid.ts';

test('Pele 绘制中文、柱形存储和分支回路，保留双向箭头',async()=>{
 const svg=await drawPele(`flowchart TB
  A[("文档<br/>索引")] <--> B[调度]
  B --> C[甲]
  B --> D[乙]
  C --> A
  D --> A`,'diagram-1');
 assert.match(svg,/class="pele pele-flowchart"/);
 assert.match(svg,/文档.*索引/s);
 assert.equal(svg.match(/class="pele-node[ "]/g).length,4);
 assert.equal(svg.match(/class="pele-edge"/g).length,5);
 assert.equal(svg.match(/class="pele-marker"/g).length,6);
 assert.match(svg,/<path d="M[^"]+C/);
});

test('其他图种按各自语法渲染，保留原有横向图',async()=>{
 for(const [type,code] of [
  ['sequence','sequenceDiagram\n A->>B: 消息\n B-->>A: 确认'],
  ['class','classDiagram\n Ticket --> Status'],
  ['state','stateDiagram-v2\n [*] --> Ready'],
  ['pie','pie\n "甲" : 3\n "乙" : 2'],
  ['flowchart','graph LR\n A-->B']
 ]){
  const svg=await drawPele(code,type);
  assert.ok(svg.includes('class="pele pele-'+type+'"'));
 }
});

test('Pele 不嵌入外部图片，未知图种和语法错误允许兼容处理',async()=>{
 const svg=await drawPele('flowchart TB\n A@{ img: "https://example.invalid/external.png", label: "测试" } --> B','image');
 assert.match(svg,/测试/);
 assert.doesNotMatch(svg,/<image\b|example\.invalid/);
 assert.equal(await drawPele('unknown-diagram','unknown'),null);
 assert.equal(await drawPele('flowchart TB\n A[未闭合','broken'),null);
});

test('超限不得转给兼容引擎，换页后不再调用旧引擎或写回图形',async()=>{
 await assert.rejects(drawPele('x'.repeat(100_001),'large'),RangeError);
 await assert.rejects(drawPele('flowchart TB\n'+'A-->B\n'.repeat(501),'edges'),{code:'limit'});
 for(const code of ['flowchart TB\n A-->B','unknown-diagram']){
  assert.equal(await renderMermaid(code,'stale',()=>false),undefined);
 }
});
