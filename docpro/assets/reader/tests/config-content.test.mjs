import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {root,inventory,pages} from '../scripts/content.mjs';
import {checkContent,anchors} from '../scripts/check-content.mjs';
async function fixture(run){
 const work=path.join(root,'.docpro/work/tests');await fs.mkdir(work,{recursive:true});const dir=await fs.mkdtemp(path.join(work,'config-'));
 const config={schemaVersion:1,project:{id:'test-unique',title:'试验阅读器'},home:'content/首页.md',sections:[],documents:{},publish:{sources:[],assets:[],aliases:{}}};
 const put=async(id,data)=>{await fs.mkdir(path.dirname(path.join(dir,id)),{recursive:true});await fs.writeFile(path.join(dir,id),data)};
 const save=async()=>put('docpro.config.json',JSON.stringify(config));
 await put(config.home,'# 首页\n');await put('.docpro/index.json',JSON.stringify({schemaVersion:1,topics:[]}));await save();
 try{await run({dir,config,put,save})}finally{await fs.rm(dir,{recursive:true,force:true})}
}
test('十二个可配置分类可构建，复制日期不改变正文维护日期',()=>fixture(async({dir,config,put,save})=>{
 for(let n=1;n<=12;n++){const id=String(n).padStart(2,'0')+'-主题',doc='content/'+id+'/说明.md';config.sections.push({id,title:'主题'+n,icon:'folder',landing:doc});config.documents[doc]={order:1,nav:{series:'main'}};await put(doc,'# 说明\n\n## 结果\n可阅读。\n')}
 await save();assert.deepEqual((await checkContent(dir)).errors,[]);const all=await pages(dir);assert.equal(all.length,13);assert.ok(all.every(p=>p.updated===undefined));
}));
test('未登记正文、错误锚点和暗线主题悬空均可定位',()=>fixture(async({dir,config,put,save})=>{
 const doc='content/01-主题/说明.md';config.sections=[{id:'01-主题',title:'主题',landing:doc}];config.documents[doc]={order:1,nav:{series:'main'}};
 await put(doc,'# 说明\n\n[查看](#不存在)\n\n## 存在\n');await put('content/01-主题/遗漏.md','# 遗漏');
 await put('.docpro/index.json',JSON.stringify({schemaVersion:1,topics:[{id:'x',primary:doc,supplements:['.docpro/missing.md']}]}));await save();
 const {errors}=await checkContent(dir);assert.ok(errors.some(e=>e.includes('未安排导航')));assert.ok(errors.some(e=>e.includes('锚点不存在')));assert.ok(errors.some(e=>e.includes('暗线索引')));
}));
test('隐藏和未登记文件不会发布，符号链接及配置穿越会拒绝',()=>fixture(async({dir,config,put,save})=>{
 await put('.docpro/secret.md','private-canary');await put('sources/unlisted.json','secret');await put('public/brand/logo.svg','<svg/>');
 config.publish.assets=['brand/logo.svg'];await save();const result=await inventory(dir);assert.equal(result.files.size,2);assert.ok(![...result.files.keys()].some(id=>id.includes('secret')));
 config.publish.assets=['content/../.docpro/secret.md'];await save();await assert.rejects(inventory(dir));
 config.publish.assets=['sources/linked/logo.svg'];await save();
 await fs.symlink(path.join(dir,'public/brand'),path.join(dir,'sources/linked'),process.platform==='win32'?'junction':'dir');
 await assert.rejects(inventory(dir),/符号链接/);
}));
test('明确登记的 private 正文和附件可在本地阅读',()=>fixture(async({dir,config,put,save})=>{
 const doc='content/private/说明.md',asset='private/附件.txt';
 config.sections=[{id:'private',title:'个人资料',landing:doc}];
 config.documents[doc]={order:1,nav:{series:'main'}};
 config.publish.assets=[asset];
 await put(doc,'# 说明\n\n[附件](../../private/附件.txt)\n');
 await put(asset,'仅供本地阅读');
 await save();
 const result=await inventory(dir);
 assert.ok(result.files.has(doc));assert.ok(result.files.has(asset));
 assert.deepEqual((await checkContent(dir)).errors,[]);
}));
test('原始来源缺失只作诊断，主线链接仍严格核验',()=>fixture(async({dir,config,put,save})=>{
 await put('sources/original.md','# 来源\n[未提供](missing.xlsx)\n');config.publish.sources=['sources/original.md'];await put(config.home,'# 首页\n[原文](../sources/original.md)\n');await save();
 const r=await checkContent(dir);assert.deepEqual(r.errors,[]);assert.equal(r.warnings.length,1);
}));
test('标题生成锚点兼容重复标题、强调和显式来源锚点',()=>{
 const a=anchors('# 标题\n\n<a id="evidence-1"></a>\n\n## **内容**与`字段`\n\n## 内容\n\n## 内容\n');
 assert.ok(a.has('evidence-1'));assert.ok(a.has('内容与字段'));assert.ok(a.has('内容-1'));
});
test('HTML标题和多行标题与浏览器锚点一致',()=>{
 const a=anchors('# T\n\n## Normal\n\n## !!!\n\nFirst\nSecond\n---\n\n## ![logo](icon.png) Text\n\n<h2 id="fixed">原生标题</h2>');
 for(const id of ['normal','section-1','first-second','text','fixed'])assert.ok(a.has(id),id);
});
test('空导航角色在构建前拒绝，避免前端编号崩溃',()=>fixture(async({dir,config,put,save})=>{
 const doc='content/01-主题/a.md';config.sections=[{id:'01-主题',title:'主题',landing:doc}];config.documents[doc]={order:1,nav:{}};await put(doc,'# 内容');await save();await assert.rejects(inventory(dir),/导航角色/);
}));
test('来源封面与父子关系保留，循环及未登记封面在构建前拒绝',()=>fixture(async({dir,config,put,save})=>{
 const parent='content/01-课程/day01.md',child='content/01-课程/准备.md';
 config.sections=[{id:'01-课程',title:'课程',landing:parent}];
 config.documents[parent]={order:1,nav:{identity:true},updated:'2026-11-10'};
 config.documents[child]={order:2,nav:{identity:true},parent};
 config.project.cover='content/封面.jpg';config.publish.assets=[config.project.cover];
 await put(parent,'# Day01\n');await put(child,'# 准备\n');await put(config.project.cover,'cover');await save();
 const all=await pages(dir);assert.equal(all.find(p=>p.id===child).presentation.parent,parent);assert.equal(all.find(p=>p.id===parent).updated,'2026-11-10');
 config.documents[parent].parent=child;await save();await assert.rejects(inventory(dir),/循环/);
 delete config.documents[parent].parent;config.project.cover='content/未提供.jpg';await save();await assert.rejects(inventory(dir),/封面图片/);
}));
test('HTML媒体的src与poster都参与资源完整性检查',()=>fixture(async({dir,config,put,save})=>{
 await put(config.home,'# 首页\n\n<video controls poster="封面.jpg"><source src="片段.mp4" type="video/mp4"></video>\n');
 const checked=await checkContent(dir);assert.equal(checked.errors.filter(e=>e.includes('未发布本地链接')).length,2);
 config.publish.assets=['content/封面.jpg','content/片段.mp4'];await put('content/封面.jpg','image');await put('content/片段.mp4','video');await save();
 assert.deepEqual((await checkContent(dir)).errors,[]);
}));
