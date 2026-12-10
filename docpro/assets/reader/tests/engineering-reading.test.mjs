import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {liveMetadata} from '../scripts/live-content.mjs';

test('工程阅读采用策划目录，原文按需读；未选资料和维护文件不进入阅读器',async t=>{
 const work=path.resolve(import.meta.dirname,'../../../.work');
 await fs.mkdir(work,{recursive:true});
 const source=await fs.mkdtemp(path.join(work,'engineering-reading-'));
 t.after(()=>fs.rm(source,{recursive:true,force:true}));
 const put=async(id,text)=>{await fs.mkdir(path.dirname(path.join(source,id)),{recursive:true});await fs.writeFile(path.join(source,id),text)};
 const featured='content/human_view/2.md',related='content/human_view/10.md';
 await put('content/首页.md','# 首页');
 await put(featured,'# 可读标题');
 await put(related,'# 阅读补充');
 await put('content/human_view/3.md','# 未发布稿件');
 await put('content/demo.pdf','未发布附件');
 await put('sources/reading.md','# 已选来源');
 await put('.docpro/note.md','# 维护上下文');
 const config={schemaVersion:1,project:{id:'engineering-test',title:'工程'},home:'content/首页.md',
  sections:[{id:'human_view',title:'研究主线',landing:featured,icon:'research'}],
  documents:{[featured]:{order:1,nav:{identity:true},displayTitle:'项目导读'},[related]:{order:2,nav:{identity:true},parent:featured}},
  publish:{sources:['sources/reading.md'],assets:[],aliases:{}}};
 await put('docpro.config.json',JSON.stringify(config));
 const model=await liveMetadata({source,id:'engineering-test'});
 assert.deepEqual(model.payload.config.sections,config.sections);
 assert.deepEqual(model.payload.pages.map(p=>p.id),['content/首页.md',featured,related,'sources/reading.md']);
 assert.equal(model.payload.pages[1].presentation.displayTitle,'项目导读');
 assert.equal(model.payload.pages[2].presentation.parent,featured);
 assert.ok(model.payload.pages.every(p=>!p.generated&&!p.markdown&&p.body.src.startsWith('live/document/')));
 assert.deepEqual(model.payload.assets,{});
 assert.deepEqual(model.generated,{});
 const plain=await liveMetadata({source:path.join(source,'content'),id:'plain-test',mode:'documents'});
 assert.ok(plain.payload.pages.some(p=>p.id==='human_view/3.md'));
 assert.ok(plain.payload.pages.some(p=>p.id==='human_view/2.md'&&p.body.src.startsWith('live/document/')));
 assert.equal(plain.payload.config.tree[0].title,'human_view');
});
