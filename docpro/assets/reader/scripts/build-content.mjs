import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {markdownSearchText} from '../src/search.ts';
import {buildPdfSearch} from './pdf-search.mjs';
import {checkContent} from './check-content.mjs';
import {verifyBuild} from './verify-build.mjs';
import {fileDigest,assetFilename} from './binary-assets.mjs';
import {root, moduleDirectory, inventory, pages, mime, isReaderAsset, walk} from './content.mjs';
import {plainDocuments} from './plain-documents.mjs';
import {sectionIcons} from './section-icons.mjs';

async function checkOutputDirectory(directory,projectRoot){
 const relativeProject=path.relative(directory,projectRoot);
 if(relativeProject!=='..'&&!relativeProject.startsWith('..'+path.sep)&&!path.isAbsolute(relativeProject))throw Error('输出目录不得覆盖项目根目录或其父目录');
 for(const name of ['content','sources','.docpro','src','scripts','tests','node_modules','public/brand']){
  const source=path.join(projectRoot,name);
  if(directory===source||directory.startsWith(source+path.sep))throw Error('输出目录不得覆盖项目来源目录：'+name);
 }
 for(let current=directory;;current=path.dirname(current)){
  const info=await fs.lstat(current).catch(error=>{if(error.code!=='ENOENT')throw error;return null});
  if(info&&(!info.isDirectory()||info.isSymbolicLink()))throw Error('输出路径不得包含符号链接或非目录：'+current);
  if(path.dirname(current)===current)break;
 }
 async function visit(current){
  for(const entry of await fs.readdir(current,{withFileTypes:true}).catch(error=>{if(error.code!=='ENOENT')throw error;return []})){
   if(entry.isSymbolicLink())throw Error('输出目录不得包含符号链接：'+entry.name);
   if(entry.isDirectory())await visit(path.join(current,entry.name));
   else if(!entry.isFile())throw Error('输出目录包含非普通文件：'+entry.name);
  }
 }
 // public只容纳品牌和生成内容，避免把其他文件当作可覆盖的缓存。
 for(const name of await fs.readdir(directory).catch(error=>{if(error.code!=='ENOENT')throw error;return []})){
  if(!['brand','content.js','licenses','assets','asset-chunks','page-chunks','search-chunks'].includes(name))throw Error('public包含未登记内容：'+name);
 }
 await visit(directory);
}

export async function buildContent({projectRoot=root,outputDir=path.join(projectRoot,'public'),readerRoot=root,plain,cacheDir,namedDownloads=false}={}){
 projectRoot=path.resolve(projectRoot);outputDir=path.resolve(outputDir);readerRoot=path.resolve(readerRoot);
 if(plain&&(outputDir===projectRoot||outputDir.startsWith(projectRoot+path.sep)))throw Error('纯文档生成物必须位于原目录之外');
 const input=plain?await plainDocuments(projectRoot,plain):null;
 const checked=input?{errors:[],warnings:input.warnings}:await checkContent(projectRoot);
 if(checked.errors.length)throw Error('内容检查失败：\n'+checked.errors.join('\n'));
 const docs=input?.docs||await pages(projectRoot),{files,aliases,config}=input||await inventory(projectRoot);
 await checkOutputDirectory(outputDir,projectRoot);
 for(const filename of plain?[]:await walk(path.join(projectRoot,'public/brand'))){
  if(!config.publish.assets.includes('brand/'+path.relative(path.join(projectRoot,'public/brand'),filename).split(path.sep).join('/')))throw Error('品牌目录包含未登记附件：'+filename);
 }
 await fs.mkdir(outputDir,{recursive:true});
 const textChunks=new Map([['page-chunks',new Set()],['search-chunks',new Set()]]);
 async function writeText(kind,value){
  const text=JSON.stringify(value),name=crypto.createHash('sha256').update(text).digest('hex')+'.js',src=kind+'/'+name;
  await fs.mkdir(path.join(outputDir,kind),{recursive:true});textChunks.get(kind).add(name);
  await fs.writeFile(path.join(outputDir,src),'window.DOCPRO_TEXT??={};window.DOCPRO_TEXT['+JSON.stringify(src)+']='+text.replaceAll('<','\\u003c')+';\n');
  return {src,bytes:Buffer.byteLength(typeof value==='string'?value:text)};
 }
 const pageMetadata=[];
 for(const doc of docs){
  const {markdown,...metadata}=doc;
  pageMetadata.push(doc.id===config.home?doc:{...metadata,body:await writeText('page-chunks',markdown)});
 }
 const pdfCacheDir=cacheDir??(plain?path.join(path.dirname(outputDir),'pdf-text-cache'):path.join(projectRoot,'.docpro/work/pdf-text-cache'));
 const pdfSearch=await buildPdfSearch([...files].filter(([id])=>isReaderAsset(id,config)),{cacheDir:pdfCacheDir});
 const search=await writeText('search-chunks',[...docs.map(doc=>({id:doc.id,text:markdownSearchText(doc.markdown)})),...pdfSearch.entries]);
 for(const [kind,expected] of textChunks){
  const directory=path.join(outputDir,kind);
  for(const name of await fs.readdir(directory).catch(()=>[])){
   if(!/^[a-f0-9]{64}\.js$/.test(name))throw Error('正文或搜索分块目录含未登记文件');
   if(!expected.has(name))await fs.unlink(path.join(directory,name));
  }
  if(!expected.size)await fs.rmdir(directory).catch(error=>{if(error.code!=='ENOENT')throw error});
 }
 const assets={},assetDirectory=path.join(outputDir,'assets'),expectedAssets=new Set();
 for(const [id,filename] of files)if(isReaderAsset(id,config)){
  const {hash,bytes}=await fileDigest(filename),name=assetFilename(hash,filename,namedDownloads),url='assets/'+name;
  assets[id]={mime:mime(filename),url,bytes};expectedAssets.add(name.split('/')[0]);
  await fs.mkdir(path.dirname(path.join(assetDirectory,name)),{recursive:true});
  await fs.copyFile(filename,path.join(assetDirectory,name));
  if(namedDownloads&&checked.portable?.includes(id)){
   if(bytes>65536)throw Error('随书保存仅支持不超过 64 KiB 的 TXT，请改用普通预览链接');
   assets[id].saveData=(await fs.readFile(path.join(assetDirectory,name))).toString('base64');
  }
  if(id.startsWith('brand/')){
   const destination=path.join(outputDir,id);
   if(destination!==filename){await fs.mkdir(path.dirname(destination),{recursive:true});await fs.copyFile(filename,destination)}
  }
 }
 for(const name of await fs.readdir(assetDirectory).catch(error=>{if(error.code!=='ENOENT')throw error;return []})){
  if(!/^[a-f0-9]{64}(?:\.[a-z0-9]{1,12})?$/.test(name))throw Error('附件目录含未登记文件');
  if(!expectedAssets.has(name))await fs.unlink(path.join(assetDirectory,name));
 }
 if(!expectedAssets.size)await fs.rmdir(assetDirectory).catch(error=>{if(error.code!=='ENOENT')throw error});
 // 同一输出目录升级时只清理由旧打包器生成的附件脚本。
 const oldChunks=path.join(outputDir,'asset-chunks');
 for(const name of await fs.readdir(oldChunks).catch(error=>{if(error.code!=='ENOENT')throw error;return []})){
  if(!/^[a-f0-9]{64}\.js$/.test(name))throw Error('附件分块目录含未登记文件');
  await fs.unlink(path.join(oldChunks,name));
 }
 await fs.rmdir(oldChunks).catch(error=>{if(error.code!=='ENOENT')throw error});
 const payload=JSON.stringify({config,icons:await sectionIcons(config.sections,config.documents),pages:pageMetadata,search,assets,aliases,builtAt:new Date().toISOString()});
 await fs.writeFile(path.join(outputDir,'content.js'),'window.DOCPRO_CONTENT='+payload.replaceAll('<','\\u003c')+';\n');
 const directory=path.join(outputDir,'licenses');await fs.mkdir(directory,{recursive:true});
 const info=JSON.parse(await fs.readFile(path.join(readerRoot,'package.json'),'utf8'));
 for(const name of Object.keys({...info.dependencies,...info.devDependencies})){
  const source=path.join(moduleDirectory(readerRoot),name);
  const filename=(await fs.readdir(source)).find(name=>/^licen[cs]e(?:\.|$)/i.test(name));
  if(filename)await fs.copyFile(path.join(source,filename),path.join(directory,name.replaceAll('/','-')+'.txt'));
 }
 await fs.copyFile(path.join(readerRoot,'THIRD_PARTY_NOTICES.md'),path.join(directory,'THIRD_PARTY_NOTICES.txt'));
 const result=await verifyBuild({projectRoot,directory:outputDir,readerRoot,contentOnly:true,cacheDir});
 return {...result,warnings:[...checked.warnings,...pdfSearch.warnings],pdfWarnings:pdfSearch.warnings,pdfStats:pdfSearch.stats};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{
  const {values}=parseArgs({options:{'project-root':{type:'string'},'output-dir':{type:'string'},'plain-id':{type:'string'},'plain-title':{type:'string'},'plain-ignore':{type:'string'}}});
  const projectRoot=path.resolve(values['project-root']||root);
  const result=await buildContent({projectRoot,outputDir:path.resolve(values['output-dir']||path.join(projectRoot,'public')),plain:values['plain-id']?{id:values['plain-id'],title:values['plain-title'],ignore:JSON.parse(values['plain-ignore']||'[]')}:undefined});
  console.log('内容打包及验收完成，'+result.pages+' 篇正文、'+result.assets+' 个资源、'+result.aliases+' 条来源映射，'+result.publicFiles+' 个发布文件。');
  if(result.warnings.length)console.log('引用或资源检查有 '+result.warnings.length+' 项提示。');
  for(const warning of result.pdfWarnings)console.log(warning);
  if(result.pdfStats.pdfs)console.log('PDF索引：'+JSON.stringify(result.pdfStats));
 }catch(error){console.error(error.message);process.exitCode=1}
}
