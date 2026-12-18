import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {markdownSearchText} from '../src/search.ts';
import {buildPdfSearch} from './pdf-search.mjs';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {root, moduleDirectory, pages, inventory, mime, isReaderPage, isReaderAsset} from './content.mjs';
import {binaryAssetPath,fileDigest,assetFilename} from './binary-assets.mjs';
import {plainDocuments} from './plain-documents.mjs';
function check(condition, message) { if (!condition) throw new Error(message); }
export async function readBundle(filename) {
  const source = await fs.readFile(filename, 'utf8');
  const match = source.match(/^\s*window\.DOCPRO_CONTENT=(\{[\s\S]*\});\s*$/);
  check(match, '文档内容包格式无效');
  return JSON.parse(match[1]);
}
export async function readAsset(asset,directory=path.join(root,'public')) {
  check(typeof asset?.src==='string' && /^asset-chunks\/[a-f0-9]{64}\.js$/.test(asset.src) && asset.data===undefined,'附件分块路径无效');
  const source=await fs.readFile(path.join(directory,asset.src),'utf8');
  const prefix='window.DOCPRO_ASSETS??={};window.DOCPRO_ASSETS['+JSON.stringify(asset.src)+']=';
  check(source.startsWith(prefix)&&source.endsWith(';\n'),'附件分块格式无效');
  const data=Buffer.from(JSON.parse(source.slice(prefix.length,-2)).data,'base64');
  check(asset.src==='asset-chunks/'+crypto.createHash('sha256').update(data).digest('hex')+'.js','附件分块校验值不一致');
  return data;
}
export async function readTextChunk(chunk,kind,directory=path.join(root,'public')) {
 check(typeof chunk?.src==='string'&&new RegExp('^'+kind+'/[a-f0-9]{64}\\.js$').test(chunk.src),'正文或搜索分块路径无效');
 const source=await fs.readFile(path.join(directory,chunk.src),'utf8'),prefix='window.DOCPRO_TEXT??={};window.DOCPRO_TEXT['+JSON.stringify(chunk.src)+']=';
 check(source.startsWith(prefix)&&source.endsWith(';\n'),'正文或搜索分块格式无效');
 const value=JSON.parse(source.slice(prefix.length,-2)),text=JSON.stringify(value);
 check(chunk.src===kind+'/'+crypto.createHash('sha256').update(text).digest('hex')+'.js','正文或搜索分块校验值不一致');
 check(chunk.bytes===Buffer.byteLength(typeof value==='string'?value:text),'正文或搜索分块字节数不一致');
 return value;
}
export async function verifyPayload(payload,directory=path.join(root,'public'),projectRoot=root,cacheDir) {
  const input=payload.config.mode==='documents'?await plainDocuments(projectRoot,{...payload.config.project,ignore:payload.config.ignore}):null;
  const docs = input?.docs||await pages(projectRoot), {files, aliases,config} = input||await inventory(projectRoot);
  check(JSON.stringify(payload.config)===JSON.stringify(config),'配置与内容包不一致');
  check(Array.isArray(payload.pages) && payload.pages.length === docs.length, '封装文档数量不一致');
  const actual = new Map(payload.pages.map(doc => [doc.id, doc]));
  check(actual.size === docs.length && [...actual.keys()].every(id=>isReaderPage(id,config)), '封装文档标识无效');
  for (const doc of docs) {
    const entry=actual.get(doc.id),{body,...metadata}=entry;
    const {markdown,...expected}=doc;
    if(doc.id===config.home)check(!body&&entry.markdown===markdown,'首页正文不一致');
    else{
      check(entry.markdown===undefined,'非首页正文不应进入启动包');
      check(await readTextChunk(body,'page-chunks',directory)===markdown,'正文分块与源文件不一致');
    }
    delete metadata.markdown;
    check(JSON.stringify(metadata)===JSON.stringify(expected),'封装文档元数据与源文件不一致');
  }
  const assets = [...files].filter(([id]) => isReaderAsset(id,config));
  const pdfSearch=await buildPdfSearch(assets,{cacheDir:cacheDir??(input?path.join(path.dirname(directory),'pdf-text-cache'):path.join(projectRoot,'.docpro/work/pdf-text-cache'))});
  check(JSON.stringify(await readTextChunk(payload.search,'search-chunks',directory))===JSON.stringify([...docs.map(doc=>({id:doc.id,text:markdownSearchText(doc.markdown)})),...pdfSearch.entries]),'封装搜索索引与源正文或PDF不一致');
  check(Object.keys(payload.assets).length === assets.length, '封装资源数量不一致');
  for (const [id, filename] of assets) {
    const asset = payload.assets[id];
    check(asset?.mime===mime(filename),'封装资源类型与原文件不一致');
    if(asset.url!==undefined){
      check(binaryAssetPath.test(asset.url)&&asset.src===undefined&&asset.data===undefined,'附件路径无效');
      if(asset.saveData!==undefined)check(/\.txt$/i.test(id)&&asset.bytes<=65536&&asset.saveData===(await fs.readFile(filename)).toString('base64'),'随书文本与原件不一致');
      const original=await fileDigest(filename),packed=await fileDigest(path.join(directory,asset.url));
      check(asset.url==='assets/'+assetFilename(original.hash,filename,asset.url.split('/').length===3)&&packed.hash===original.hash&&packed.bytes===original.bytes&&asset.bytes===original.bytes,'封装资源与原文件不一致');
    }else check((await readAsset(asset,directory)).equals(await fs.readFile(filename)), '封装资源与原文件不一致');
  }
  check(Object.keys(payload.assets).every(id=>isReaderAsset(id,config)), '封装含未授权资源');
  check(JSON.stringify(payload.aliases) === JSON.stringify(aliases), '封装来源引用映射不一致');
  return {pages: docs.length, assets: assets.length, aliases: Object.keys(aliases).length};
}
export async function publicFileIds(config,{html=false,payload,readerRoot=root,directory=path.join(root,'public')}={}) {
 const info=JSON.parse(await fs.readFile(path.join(readerRoot,'package.json'),'utf8'));
 const ids=new Set(['content.js',...(html?['index.html']:[]),...config.publish.assets.filter(id=>id.startsWith('brand/')),'licenses/THIRD_PARTY_NOTICES.txt']);
 payload??=await readBundle(path.join(directory,'content.js'));
 for(const asset of Object.values(payload.assets)){
  if(asset.url!==undefined){check(binaryAssetPath.test(asset.url),'附件路径无效');ids.add(asset.url)}
  else{check(/^asset-chunks\/[a-f0-9]{64}\.js$/.test(asset.src),'附件分块路径无效');ids.add(asset.src)}
 }
 for(const page of payload.pages)if(page.body){check(/^page-chunks\/[a-f0-9]{64}\.js$/.test(page.body.src),'正文分块路径无效');ids.add(page.body.src)}
 check(/^search-chunks\/[a-f0-9]{64}\.js$/.test(payload.search?.src),'搜索分块路径无效');ids.add(payload.search.src);
 for(const name of Object.keys({...info.dependencies,...info.devDependencies})) {
  const names=await fs.readdir(path.join(moduleDirectory(readerRoot),name));
  if(names.some(n=>/^licen[cs]e(?:\.|$)/i.test(n)))ids.add('licenses/'+name.replaceAll('/','-')+'.txt');
 }
 return ids;
}
export async function verifyPublicFiles(directory,allowed=new Set(['index.html'])) {
 check(!(await fs.lstat(directory)).isSymbolicLink(),'发布目录不得是符号链接');
 let count=0;
 async function visit(current){
  for(const entry of await fs.readdir(current,{withFileTypes:true})){
   const filename=path.join(current,entry.name),id=path.relative(directory,filename).split(path.sep).join('/');
   check(!entry.isSymbolicLink(),'发布目录不得含符号链接：'+id);
   if(entry.isDirectory()){
    check([...allowed].some(item=>item.startsWith(id+'/')),'发布目录含未登记目录：'+id);
    await visit(filename);continue;
   }
   check(allowed.has(id),'发布目录含未登记文件：'+id);
   count++;
  }
 }
 await visit(directory);return count;
}
export async function verifyBuild({projectRoot=root,directory=path.join(root,'dist'),readerRoot=root,contentOnly=false,cacheDir}={}) {
  if(!contentOnly){
    const html = await fs.readFile(path.join(directory, 'index.html'), 'utf8');
    check(!html.includes('id="local-file-entry"') && !html.includes('src="/src/main.ts"'), '构建成品仍含开发入口');
    check(html.includes('<style') && !html.includes('id="password"') && !html.includes('id="login"'), '构建成品含密码准入或缺少样式');
  }
  const payload=await readBundle(path.join(directory,'content.js'));
  const result = await verifyPayload(payload,directory,projectRoot,cacheDir);
  const config=payload.config;
  return {...result,publicFiles:await verifyPublicFiles(directory,await publicFileIds(config,{html:!contentOnly,payload,readerRoot,directory}))};
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const {values}=parseArgs({options:{'project-root':{type:'string'},'output-dir':{type:'string'},'content-only':{type:'boolean',default:false}}});
    const projectRoot=path.resolve(values['project-root']||root);
    const result=await verifyBuild({projectRoot,directory:path.resolve(values['output-dir']||path.join(projectRoot,values['content-only']?'public':'dist')),contentOnly:values['content-only']});
    console.log(`构建验收通过，${result.pages} 篇正文、${result.assets} 个资源、${result.aliases} 条来源映射，${result.publicFiles} 个成品文件。`);
  } catch(error) { console.error(error.message);process.exitCode=1; }
}
