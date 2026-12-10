import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {root,mime} from '../scripts/content.mjs';
import {buildContent} from '../scripts/build-content.mjs';
import {liveMetadata} from '../scripts/live-content.mjs';
import {readBundle,readTextChunk,verifyBuild,verifyPublicFiles} from '../scripts/verify-build.mjs';

async function fixture(run){
 const workspace=path.join(root,'tmp');await fs.mkdir(workspace,{recursive:true});
 const temporary=await fs.mkdtemp(path.join(workspace,'content-package-'));
 const readerRoot=path.join(temporary,'reader');
 async function put(filename,value){await fs.mkdir(path.dirname(filename),{recursive:true});await fs.writeFile(filename,value)}
 await put(path.join(readerRoot,'package.json'),JSON.stringify({dependencies:{sample:'1'}}));
 await put(path.join(readerRoot,'node_modules/sample/LICENSE'),'sample license');
 await put(path.join(readerRoot,'THIRD_PARTY_NOTICES.md'),'reader notices');
 async function project(id){
  const directory=path.join(temporary,id),config={schemaVersion:1,project:{id,title:id,logo:'brand/logo.svg'},home:'content/首页.md',
   sections:[{id:'指南',title:'指南',landing:'content/指南/说明.md'}],
   documents:{'content/指南/说明.md':{order:1,nav:{identity:true}}},
   publish:{sources:['sources/reference.md'],assets:['brand/logo.svg','content/figure.svg'],aliases:{'reference.md':'sources/reference.md'}}};
  await put(path.join(directory,'docpro.config.json'),JSON.stringify(config));
  await put(path.join(directory,'content/首页.md'),'# '+id+'\n\n[说明](指南/说明.md)\n');
  await put(path.join(directory,'content/指南/说明.md'),'# 说明\n\n'+id+' 的正文\n\n![图](../figure.svg)\n\n[依据](../../sources/reference.md)\n');
  await put(path.join(directory,'content/figure.svg'),'<svg>'+id+'</svg>');
  await put(path.join(directory,'public/brand/logo.svg'),'<svg>brand '+id+'</svg>');
  await put(path.join(directory,'sources/reference.md'),'# 依据\n\n'+id+' 的依据\n');
  await put(path.join(directory,'.docpro/index.json'),JSON.stringify({schemaVersion:1,topics:[]}));
  await put(path.join(directory,'.docpro/private/canary.txt'),'PRIVATE_CANARY_'+id);
  return directory;
 }
 async function snapshot(directory){
  const result={};
  async function visit(current){for(const item of await fs.readdir(current,{withFileTypes:true})){
   const filename=path.join(current,item.name);
   if(item.isDirectory())await visit(filename);else result[path.relative(directory,filename)]=await fs.readFile(filename,'utf8');
  }}
  await visit(directory);return result;
 }
 try{await run({temporary,readerRoot,project,put,snapshot})}
 finally{await fs.rm(temporary,{recursive:true,force:true})}
}

test('共享阅读器为两个无依赖的项目分别打包；正文、附件和搜索不串项目，不改来源',()=>fixture(async({temporary,readerRoot,project,snapshot})=>{
 const projects=await Promise.all(['alpha','beta'].map(project));
 const before=await Promise.all(projects.map(snapshot));
 const outputs=projects.map(p=>path.join(temporary,'packages',path.basename(p)));
 for(let i=0;i<projects.length;i++){
  const result=await buildContent({projectRoot:projects[i],outputDir:outputs[i],readerRoot});
  assert.equal(result.pages,3);assert.equal(result.assets,2);assert.equal(result.aliases,1);
  const payload=await readBundle(path.join(outputs[i],'content.js'));
  assert.equal(payload.config.project.id,path.basename(projects[i]));
  const page=payload.pages.find(p=>p.id==='content/指南/说明.md');
  assert.equal(page.markdown,undefined);
  assert.match(await readTextChunk(page.body,'page-chunks',outputs[i]),new RegExp(path.basename(projects[i])));
  const search=await readTextChunk(payload.search,'search-chunks',outputs[i]);
  assert.ok(search.some(p=>p.text.includes(path.basename(projects[i]))));
  assert.equal(await fs.readFile(path.join(outputs[i],'brand/logo.svg'),'utf8'),'<svg>brand '+path.basename(projects[i])+'</svg>');
  assert.equal(await fs.readFile(path.join(outputs[i],'licenses/sample.txt'),'utf8'),'sample license');
  const all=JSON.stringify(await snapshot(outputs[i]));
  assert.doesNotMatch(all,/PRIVATE_CANARY|node_modules/);
  assert.deepEqual(await snapshot(projects[i]),before[i]);
 }
 await assert.rejects(verifyBuild({projectRoot:projects[1],directory:outputs[0],readerRoot,contentOnly:true}),/配置与内容包不一致/);
}));

test('只改章节配置即可换图，实时与静态均不携带整库',()=>fixture(async({temporary,readerRoot,project,put})=>{
 const source=await project('icons'),file=path.join(source,'docpro.config.json'),config=JSON.parse(await fs.readFile(file,'utf8'));
 for(const name of ['tabler:rocket','tabler:filled/star']){
  config.sections[0].icon=name;
  await put(file,JSON.stringify(config));
  const live=(await liveMetadata({source,id:'icons'})).payload;
  const outputDir=path.join(temporary,'export');
  await buildContent({projectRoot:source,outputDir,readerRoot});
  const exported=await readBundle(path.join(outputDir,'content.js'));
  assert.deepEqual(Object.keys(live.icons),[name]);
  assert.deepEqual(Object.keys(exported.icons),[name]);
  assert.equal(live.icons[name],exported.icons[name]);
  assert.equal(live.config.project.logo,'brand/logo.svg');
 }
}));

test('单项目重新打包只清理自身过期分块，不改变另一项目内容包',()=>fixture(async({temporary,readerRoot,project,snapshot,put})=>{
 const alpha=await project('alpha'),beta=await project('beta');
 const a=path.join(temporary,'a-out'),b=path.join(temporary,'b-out');
 await buildContent({projectRoot:alpha,outputDir:a,readerRoot});
 await buildContent({projectRoot:beta,outputDir:b,readerRoot});
 const beforeB=await snapshot(b),old=await readBundle(path.join(a,'content.js'));
 const obsolete=old.pages.find(p=>p.id==='content/指南/说明.md').body.src;
 await put(path.join(alpha,'content/指南/说明.md'),'# 说明\n\n新正文\n');
 await buildContent({projectRoot:alpha,outputDir:a,readerRoot});
 await assert.rejects(fs.stat(path.join(a,obsolete)),{code:'ENOENT'});
 assert.deepEqual(await snapshot(b),beforeB);
}));

test('附件按原字节打包与校验，不整文件读入内存；媒体MIME、旧包清理及篡改检查有效',()=>fixture(async({temporary,readerRoot,project,put})=>{
 const projectRoot=await project('media'),outputDir=path.join(temporary,'out');
 const configFile=path.join(projectRoot,'docpro.config.json'),config=JSON.parse(await fs.readFile(configFile,'utf8'));
 config.publish.assets.push('content/movie.MP4','content/reference.pdf');
 await put(configFile,JSON.stringify(config));
 const movie=Buffer.alloc(2*1024*1024,0xa5),pdf=Buffer.from('%PDF-1.7\nsynthetic fixture');
 await put(path.join(projectRoot,'content/movie.MP4'),movie);
 await put(path.join(projectRoot,'content/reference.pdf'),pdf);
 const oldChunk='asset-chunks/'+'c'.repeat(64)+'.js';
 await put(path.join(outputDir,oldChunk),'old generated attachment');
 const originalReadFile=fs.readFile;
 fs.readFile=(filename,...args)=>{
  if(/\.(mp4|pdf)$/i.test(String(filename)))throw Error('附件不得整文件readFile');
  return originalReadFile(filename,...args);
 };
 let payload;
 try{
  await buildContent({projectRoot,outputDir,readerRoot});
  payload=await readBundle(path.join(outputDir,'content.js'));
  await verifyBuild({projectRoot,directory:outputDir,readerRoot,contentOnly:true});
 }finally{fs.readFile=originalReadFile}
 const asset=payload.assets['content/movie.MP4'];
 assert.match(asset.url,/^assets\/[a-f0-9]{64}\.mp4$/);
 assert.equal(asset.mime,'video/mp4');assert.equal(asset.bytes,movie.length);
 assert.equal(asset.src,undefined);assert.equal(asset.data,undefined);
 assert.deepEqual(await fs.readFile(path.join(outputDir,asset.url)),movie);
 assert.deepEqual(await fs.readFile(path.join(outputDir,payload.assets['content/reference.pdf'].url)),pdf);
 assert.equal(payload.assets['content/reference.pdf'].mime,'application/pdf');
 await assert.rejects(fs.stat(path.join(outputDir,'asset-chunks')),{code:'ENOENT'});
 await fs.appendFile(path.join(outputDir,asset.url),'changed');
 await assert.rejects(verifyBuild({projectRoot,directory:outputDir,readerRoot,contentOnly:true}),/资源与原文件不一致/);
 await put(path.join(projectRoot,'content/movie.MP4'),Buffer.from('replacement'));
 await buildContent({projectRoot,outputDir,readerRoot});
 await assert.rejects(fs.stat(path.join(outputDir,asset.url)),{code:'ENOENT'});
 for(const [extension,type] of Object.entries({webm:'video/webm',mov:'video/quicktime',m4v:'video/mp4',mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg'}))assert.equal(mime('clip.'+extension),type);
}));

test('打包前拒绝未知输出、源目录覆盖和符号链接，不覆盖用户文件',()=>fixture(async({temporary,readerRoot,project,put})=>{
 const projectRoot=await project('alpha'),outputDir=path.join(temporary,'out');
 await put(path.join(outputDir,'notes.md'),'user work');
 await assert.rejects(buildContent({projectRoot,outputDir,readerRoot}),/未登记内容/);
 assert.equal(await fs.readFile(path.join(outputDir,'notes.md'),'utf8'),'user work');
 await assert.rejects(buildContent({projectRoot,outputDir:projectRoot,readerRoot}),/覆盖项目根/);
 await assert.rejects(buildContent({projectRoot,outputDir:path.parse(projectRoot).root,readerRoot}),/覆盖项目根/);
 await assert.rejects(buildContent({projectRoot,outputDir:path.join(projectRoot,'content/out'),readerRoot}),/覆盖项目来源/);
 const linked=path.join(temporary,'linked');await fs.symlink(outputDir,linked,process.platform==='win32'?'junction':'dir');
 await assert.rejects(buildContent({projectRoot,outputDir:linked,readerRoot}),/符号链接/);
 const nested=path.join(temporary,'nested');await fs.mkdir(nested);
 await fs.symlink(outputDir,path.join(nested,'brand'),process.platform==='win32'?'junction':'dir');
 await assert.rejects(buildContent({projectRoot,outputDir:nested,readerRoot}),/符号链接/);
 await assert.rejects(verifyPublicFiles(linked),/符号链接/);
}));

test('内容问题在输出前失败；分块篡改与未登记文件在独立复验中失败',()=>fixture(async({temporary,readerRoot,project,put})=>{
 const projectRoot=await project('alpha'),outputDir=path.join(temporary,'out');
 await put(path.join(projectRoot,'content/未登记.md'),'# 未登记\n');
 await assert.rejects(buildContent({projectRoot,outputDir,readerRoot}),/正文未安排导航/);
 await assert.rejects(fs.stat(outputDir),{code:'ENOENT'});
 await fs.unlink(path.join(projectRoot,'content/未登记.md'));
 await buildContent({projectRoot,outputDir,readerRoot});
 const payload=await readBundle(path.join(outputDir,'content.js'));
 await put(path.join(outputDir,'secret.txt'),'PRIVATE_CANARY');
 await assert.rejects(verifyBuild({projectRoot,directory:outputDir,readerRoot,contentOnly:true}),/未登记文件/);
 await fs.unlink(path.join(outputDir,'secret.txt'));
 const body=payload.pages.find(p=>p.id==='content/指南/说明.md').body;
 await fs.appendFile(path.join(outputDir,body.src),'tampered');
 await assert.rejects(verifyBuild({projectRoot,directory:outputDir,readerRoot,contentOnly:true}),/分块格式无效/);
}));

test('默认输出仍是独立工程public，品牌原件保留，内容包不需要本机服务',()=>fixture(async({readerRoot,project,put})=>{
 const projectRoot=await project('standalone'),outputDir=path.join(projectRoot,'public');
 const logo=await fs.readFile(path.join(outputDir,'brand/logo.svg'),'utf8');
 await buildContent({projectRoot,readerRoot});
 assert.equal(await fs.readFile(path.join(outputDir,'brand/logo.svg'),'utf8'),logo);
 const payload=await readBundle(path.join(outputDir,'content.js'));
 assert.ok(payload.pages.every(page=>!page.body||page.body.src.startsWith('page-chunks/')));
 assert.doesNotMatch(JSON.stringify(payload),/localhost|127\.0\.0\.1|register\.json/);
 await put(path.join(outputDir,'index.html'),'<style>body{}</style><script src="./content.js"></script>');
 const result=await verifyBuild({projectRoot,directory:outputDir,readerRoot});
 assert.equal(result.pages,3);
}));

test('CLI显式项目与输出目录不依赖cwd，内容包可独立复验',()=>fixture(async({temporary,project})=>{
 const projectRoot=await project('cli-project'),outputDir=path.join(temporary,'内容包');
 const args=['--project-root',projectRoot,'--output-dir',outputDir];
 const built=execFileSync(process.execPath,[path.join(root,'scripts/build-content.mjs'),...args],{cwd:temporary,encoding:'utf8'});
 assert.match(built,/内容打包及验收完成/);
 const verified=execFileSync(process.execPath,[path.join(root,'scripts/verify-build.mjs'),...args,'--content-only'],{cwd:temporary,encoding:'utf8'});
 assert.match(verified,/构建验收通过/);
 assert.equal((await readBundle(path.join(outputDir,'content.js'))).config.project.id,'cli-project');
}));
