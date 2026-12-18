import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import MarkdownIt from 'markdown-it';
import {root,pages,inventory,allLinks,resolveLink,walk,safeFile} from './content.mjs';
const md=new MarkdownIt({html:true});md.validateLink=()=>true;
export function inspectMarkdown(source){
 const tokens=md.parse(source,{}),lines=source.split(/\r?\n/),fenceErrors=[];let h1=0;
 for(const t of tokens){if(t.type==='heading_open'&&t.tag==='h1')h1++;if(t.type==='fence'&&!new RegExp('^(?:[ \\t]*>[ \\t]?)*[ \\t]*'+t.markup[0]+'{'+t.markup.length+',}[ \\t]*$').test(lines[t.map[1]-1]||''))fenceErrors.push(t.map[0]+1)}
 return {h1,fenceErrors,links:allLinks(source)};
}
export function anchors(source){
 const html=md.render(source).replace(/<!--[\s\S]*?-->/g,''),ids=new Set(),counts=new Map();let index=0;
 for(const m of html.matchAll(/<[a-z][^>]*?\bid=["']([^"']+)["'][^>]*>/gi))ids.add(md.utils.unescapeAll(m[1]));
 for(const m of html.matchAll(/<h([2-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi)){
  const text=md.utils.unescapeAll(m[3].replace(/<[^>]+>/g,''));
  const slug=text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s+/g,'-')||'section-'+index;
  const count=counts.get(slug)||0;counts.set(slug,count+1);index++;
  if(!/\bid=["']/.test(m[2]))ids.add(slug+(count?'-'+count:''));
 }return ids;
}
export async function checkContent(directory=root){
 const portable=new Set(),errors=[],warnings=[],{files,config,aliases}=await inventory(directory),docs=await pages(directory),byId=new Map(docs.map(d=>[d.id,d]));
 for(const filename of await walk(path.join(directory,'content')))if(filename.endsWith('.md')&&!files.has(path.relative(directory,filename).split(path.sep).join('/')))errors.push('正文未安排导航：'+path.relative(directory,filename));
 for(const doc of docs){
  const inspected=inspectMarkdown(doc.markdown);
  if(!doc.sourceOnly){
   if(inspected.h1!==1)errors.push(doc.id+': 一级标题应恰好一个');
   for(const line of inspected.fenceErrors)errors.push(doc.id+':'+line+': 围栏未闭合');
   for(const match of doc.markdown.matchAll(/```mermaid\s*\n[\s\S]*?```/g))if(/\b(?:flowchart|graph)\s+(?:LR|RL|BT|TD)\b|\bdirection\s+(?:LR|RL|BT|TD)\b/.test(match[0]))errors.push(doc.id+': 支持方向的图使用TB');
   const parts=doc.id.split('/');for(let n=3;n<parts.length;n++){const folder=parts.slice(0,n).join('/')+'/';if(!config.documents[folder])errors.push('目录未安排阅读位置：'+folder)}
  }
  for(const href of inspected.links){
   if(/^(https?:|mailto:|data:|blob:)/i.test(href))continue;
   const target=resolveLink(href,doc.id,aliases),other=target&&byId.get(target.id);
   if(target?.anchor==='docpro-save'&&/\.txt$/i.test(target.id))portable.add(target.id);
   const problem=!target||!files.has(target.id)?'未发布本地链接 '+href:target.anchor&&other&&!anchors(other.markdown).has(target.anchor)?'章节锚点不存在 '+href:null;
   if(problem)(doc.sourceOnly?warnings:errors).push(doc.id+': '+problem);
  }
 }
 const indexPath=path.join(directory,'.docpro/index.json');
 try{
  const index=JSON.parse(await fs.readFile(indexPath,'utf8')),ids=new Set();
  if(index.schemaVersion!==1||!Array.isArray(index.topics))throw Error('索引结构无效');
  for(const t of index.topics){
   if(!t.id||ids.has(t.id))throw Error('主题编号重复或缺失：'+t.id);ids.add(t.id);
   if(!byId.has(t.primary)||!t.primary.startsWith('content/'))throw Error('主题主文档未发布：'+t.primary);
   for(const ref of [...(t.supplements||[]),...(t.sources||[]),...(t.related||[])]){
    if(typeof ref!=='string'||ref.startsWith('/')||ref.includes('\\')||ref.split('/').includes('..'))throw Error('索引引用越界：'+ref);
    await safeFile(directory,ref.split('#')[0]);
    const [id,anchor]=ref.split('#');if(anchor&&!anchors(await fs.readFile(path.join(directory,id),'utf8')).has(anchor))throw Error('暗线索引锚点不存在：'+ref);
   }
  }
 }catch(e){errors.push('暗线索引：'+e.message)}
 return {portable:[...portable],errors:[...new Set(errors)],warnings:[...new Set(warnings)],counts:{documents:docs.filter(d=>!d.sourceOnly).length,sources:docs.filter(d=>d.sourceOnly).length},rootDirectories:config.sections.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{const r=await checkContent();console.log(`内容检查：${r.rootDirectories} 类，${r.counts.documents} 篇正文，${r.counts.sources} 篇来源。`);r.errors.forEach(e=>console.error(e));if(r.warnings.length)console.log(`来源快照有 ${r.warnings.length} 项未收录引用；详见 npm run check:sources。`);if(process.argv.includes('--sources'))r.warnings.forEach(w=>console.log(w));process.exitCode=r.errors.length?1:0}catch(e){console.error(e.message);process.exitCode=1}
}
