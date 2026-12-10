import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {root,resolveLink} from '../scripts/content.mjs';
import {plainDocuments,documentIgnore} from '../scripts/plain-documents.mjs';
import {buildContent} from '../scripts/build-content.mjs';
import {readBundle,readTextChunk,verifyBuild} from '../scripts/verify-build.mjs';

async function fixture(run){
 await fs.mkdir(path.join(root,'tmp'),{recursive:true});
 const temp=await fs.mkdtemp(path.join(root,'tmp/plain-')),source=path.join(temp,'我的文档'),reader=path.join(temp,'reader'),output=path.join(temp,'packs/v1');
 const put=async(rel,value)=>{const file=path.join(source,rel);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,value)};
 await fs.mkdir(source);await fs.mkdir(reader);
 await fs.writeFile(path.join(reader,'package.json'),'{}');await fs.writeFile(path.join(reader,'THIRD_PARTY_NOTICES.md'),'notices');
 async function snapshot(){const result={};async function visit(dir){for(const e of await fs.readdir(dir,{withFileTypes:true})){const file=path.join(dir,e.name);result[path.relative(source,file)]=e.isDirectory()?'directory':(await fs.readFile(file)).toString('base64');if(e.isDirectory())await visit(file)}}await visit(source);return result}
 try{await run({source,reader,output,put,snapshot})}finally{await fs.rm(temp,{recursive:true,force:true})}
}

test('纯文档只生成一份目录首页，文件夹只在树中出现，真实文件保持不变',()=>fixture(async({source,put})=>{
 await put('2.说明.MD','无一级标题\n\n## 原标题\n');await put('子目录/index.md','# 一\n\n# 二\n');await put('子目录/a.png',Buffer.from([1,2,3]));
 await fs.mkdir(path.join(source,'空目录'));await put('.git/config','不展示');
 const data=await plainDocuments(source,{title:'别名'});
 assert.equal(data.config.project.title,'别名');assert.equal(data.config.project.logo,'');assert.equal(data.config.project.cover,undefined);
 assert.equal(data.config.mode,'documents');assert.equal(data.docs.find(d=>d.id==='2.说明.MD').markdown,'无一级标题\n\n## 原标题\n');
 assert.equal(data.docs.find(d=>d.id==='子目录/index.md').markdown,'# 一\n\n# 二\n');
 assert.equal(data.config.tree.length,3);
 const home=data.docs.find(d=>d.id===data.config.home);assert.match(home.markdown,/^# 别名\n\n- /);
 assert.equal(home.markdown.split('\n').filter(line=>line.startsWith('- ')).length,3);
 const empty=data.config.tree.find(n=>n.title==='空目录');assert.equal(empty.pageId,undefined);assert.deepEqual(empty.children,[]);
 assert.ok(data.config.tree.find(n=>n.title==='子目录').children.some(n=>n.title==='index.md'));
 assert.match(home.markdown,/#docpro-folder=/);
 assert.equal(data.aliases['子目录/'],undefined);
 assert.equal(data.docs.length,4);
 assert.ok(!JSON.stringify(data.config).includes('.git'));
 const fallback=await plainDocuments(source);assert.equal(fallback.config.project.title,'我的文档');assert.equal(fallback.config.project.id,data.config.project.id);
}));

test('纯文档复用打包和独立复验，源码零新增零改写；任意标题和LR图不被拒绝',()=>fixture(async({source,reader,output,put,snapshot})=>{
 const raw='# 一级一\n\n# 一级二\n\n```mermaid\nflowchart LR\n A-->B\n```\n\n$$x^2$$\n\n|甲|乙|\n|-|-|\n|1|2|\n\n![图](图%20%23.svg)\n[缺失](missing.md)\n';
 await put('笔记.md',raw);await put('图 #.svg','<svg xmlns="http://www.w3.org/2000/svg"/>');
 const before=await snapshot();
 const result=await buildContent({projectRoot:source,outputDir:output,readerRoot:reader,plain:{id:'plain-test',title:'测试'}});
 assert.ok(result.warnings.some(w=>w.includes('missing.md')));
 const payload=await readBundle(path.join(output,'content.js'));
 const page=payload.pages.find(p=>p.id==='笔记.md');assert.equal(await readTextChunk(page.body,'page-chunks',output),raw);
 assert.ok(payload.assets['图 #.svg']);
 await verifyBuild({projectRoot:source,directory:output,readerRoot:reader,contentOnly:true});
 assert.deepEqual(await snapshot(),before);
 await assert.rejects(buildContent({projectRoot:source,outputDir:path.join(source,'public'),readerRoot:reader,plain:{}}),/原目录之外/);
}));

test('空文档项目有首页；生成路径不与用户同名目录冲突',()=>fixture(async({source,put})=>{
 let data=await plainDocuments(source);assert.deepEqual(data.config.tree,[]);assert.equal(data.docs.length,1);
 await put('docpro-generated/user.md','原文');data=await plainDocuments(source);
 assert.ok(data.config.home.startsWith('docpro-generated-/'));assert.ok(data.docs.some(d=>d.id==='docpro-generated/user.md'));
}));

test('ignore 精确排除文件或目录子树，不误伤同名前缀、其他层级和独立注册',()=>fixture(async({source,reader,output,put,snapshot})=>{
 await put('knowledge/a.md','# 单独知识库');await put('knowledge/image.svg','<svg/>');
 await put('knowledge2/keep.md','# 保留');await put('other/knowledge/keep.md','# 保留');
 await put('hide.md','# 隐藏');await put('visible.md','# 正文\n\n[被忽略](knowledge/a.md)');
 const before=await snapshot(),ignore=['./knowledge/','hide.md'];
 const result=await buildContent({projectRoot:source,outputDir:output,readerRoot:reader,plain:{ignore}});
 const payload=await readBundle(path.join(output,'content.js'));
 assert.deepEqual(payload.config.ignore,['knowledge','hide.md']);
 assert.ok(!payload.pages.some(p=>p.id.startsWith('knowledge/')||p.id==='hide.md'));
 assert.ok(!payload.assets['knowledge/image.svg']);
 assert.ok(payload.pages.some(p=>p.id==='knowledge2/keep.md'));
 assert.ok(payload.pages.some(p=>p.id==='other/knowledge/keep.md'));
 assert.ok(result.warnings.some(w=>w.includes('knowledge/a.md')));
 await verifyBuild({projectRoot:source,directory:output,readerRoot:reader,contentOnly:true});
 const child=await plainDocuments(path.join(source,'knowledge'));assert.ok(child.docs.some(p=>p.id==='a.md'));
 assert.deepEqual(await snapshot(),before);
 for(const invalid of ['knowledge',['../escape'],['/absolute'],[''],['C:/absolute'],['a\\b']])assert.throws(()=>documentIgnore(invalid),/ignore/);
}));
