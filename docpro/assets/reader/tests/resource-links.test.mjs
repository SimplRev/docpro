import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';

const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
const handlers=['resourceIdentity','resource'].map(name=>{
 const match=source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));
 assert.ok(match,`找不到实际 ${name} 处理器`);return match[0];
}).join('\n');
const pdf='content/originals/申报书.pdf',video='content/originals/课程.mp4',doc='content/明线/总览.md';
const raw='http://127.0.0.1:50986/p/project/assets/abc.pdf';
const resource=vm.runInNewContext(stripTypeScriptTypes(handlers)+';resource',{
 URL,current:{id:doc},home:doc,folderLinkPrefix:'#docpro-folder=',
 payload:{pages:[{id:doc}],assets:{[pdf]:{mime:'application/pdf'},[video]:{mime:'video/mp4'}}},
 assetURL:async id=>id===pdf?raw:raw.replace('.pdf','.mp4'),
 routeURL:(id,anchor)=>`#/${encodeURIComponent(id)}/${encodeURIComponent(anchor)}`,
});

test('正文PDF来源页码保留等号及组合参数，不把整个fragment编码成页名',async()=>{
 assert.equal(await resource('../originals/申报书.pdf#page=19')(),raw+'#page=19');
 assert.equal(await resource('../originals/申报书.pdf#page=23&zoom=125')(),raw+'#page=23&zoom=125');
});
test('首页文件夹链接保留为侧栏操作，不变成文档路由',()=>{
 assert.equal(resource('#docpro-folder=notes%2F'),'#docpro-folder=notes%2F');
});
test('媒体时间片段与中文PDF命名目的地仍是合法URL，正文锚点继续使用阅读器路由',async()=>{
 assert.equal(await resource('../originals/课程.mp4#t=30,60')(),raw.replace('.pdf','.mp4')+'#t=30,60');
 assert.equal(await resource('../originals/申报书.pdf#nameddest=第一章')(),raw+'#nameddest='+encodeURIComponent('第一章'));
 assert.equal(resource('#第一章'),`#/${encodeURIComponent(doc)}/${encodeURIComponent('第一章')}`);
});

test('带井号和百分号的上级目录不截断子页的相对附件路径',async()=>{
 const special='章节 # 50% & 内容/讲义/首页.md',asset='章节 # 50% & 内容/图 1.svg';
 const resolve=vm.runInNewContext(stripTypeScriptTypes(handlers)+';resourceIdentity',{URL,current:{id:special},payload:{}});
 assert.equal(resolve('../图%201.svg').id,asset);
 const {resolveLink}=await import('../scripts/content.mjs');
 assert.equal(resolveLink('../图%201.svg',special).id,asset);
});
