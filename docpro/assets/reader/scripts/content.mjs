import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';
import MarkdownIt from 'markdown-it';
import {sourceHeadings} from './presentation.mjs';
import {headingRole} from '../src/document-structure.ts';
export const root=path.resolve(import.meta.dirname,'..');
// Source checkouts keep modules locally. The shared reader uses its parent's lockfile.
export function moduleDirectory(readerRoot){
 const local=path.join(readerRoot,'node_modules');
 return existsSync(local)?local:path.join(path.dirname(readerRoot),'node_modules');
}
export const relative=filename=>path.relative(root,filename).split(path.sep).join('/');
const markdown=new MarkdownIt({html:true});markdown.validateLink=()=>true;
export const canonical=id=>typeof id==='string'&&id.length>0&&!id.startsWith('/')&&!id.includes('\\')&&!id.split('/').some(p=>p===''||/^[a-z]:/i.test(p)||p.startsWith('.'));
export const allowed=id=>canonical(id)&&!id.split('/').some(p=>['node_modules','dist'].includes(p));
export async function loadConfig(directory=root){
 const c=JSON.parse(await fs.readFile(path.join(directory,'docpro.config.json'),'utf8'));
 if(c.schemaVersion!==1||!c.project?.id||!c.project?.title||!Array.isArray(c.sections)||!c.documents||!c.publish)throw Error('docpro.config.json 配置结构不完整');
 if(!allowed(c.home)||!c.home.startsWith('content/')||!c.home.endsWith('.md'))throw Error('首页须为content内Markdown');
 if(!/^[a-zA-Z0-9_-]+$/.test(c.project.id))throw Error('project.id 只使用字母数字下划线连字符');
 const sections=new Set();
 for(const s of c.sections){if(!allowed(s.id)||s.id.includes('/')||!s.title||sections.has(s.id)||!s.landing?.startsWith('content/'+s.id+'/'))throw Error('分类标识或入口无效：'+s.id);sections.add(s.id)}
 for(const [id,role] of Object.entries(c.documents)){
  if(!allowed(id.replace(/\/$/,''))||!id.startsWith('content/')||!sections.has(id.split('/')[1])||!(id.endsWith('.md')||id.endsWith('/'))||!Number.isFinite(role.order)||!role.nav)throw Error('文档顺序或角色无效：'+id);
  if([Boolean(role.nav.label),Boolean(role.nav.series),role.nav.identity===true].filter(Boolean).length!==1)throw Error('导航角色须指定且仅指定series、label或identity：'+id);
  if(role.updated&&!/^\d{4}-\d{2}-\d{2}$/.test(role.updated))throw Error('维护日期应为YYYY-MM-DD：'+id);
  if(role.parent){
   if(!id.endsWith('.md')||!c.documents[role.parent]||!role.parent.endsWith('.md')||role.parent.split('/')[1]!==id.split('/')[1])throw Error('父文档须为同分类中已登记的正文：'+id);
   const seen=new Set([id]);let parent=role.parent;
   while(parent){if(seen.has(parent))throw Error('父文档关系存在循环：'+id);seen.add(parent);parent=c.documents[parent]?.parent}
  }
 }
 for(const [kind,items] of Object.entries({sources:c.publish.sources,assets:c.publish.assets})){
  if(!Array.isArray(items)||new Set(items).size!==items.length)throw Error('发布清单无效或重复：'+kind);
  for(const id of items){if(!allowed(id)||!(kind==='sources'?id.startsWith('sources/')&&id.endsWith('.md'):/^(content|sources|brand|private)\//.test(id)&&!id.endsWith('.md')))throw Error('不允许发布：'+id)}
 }
 for(const image of [c.project.logo,c.project.mark,c.project.cover].filter(Boolean))if(!c.publish.assets.includes(image))throw Error('品牌或封面图片未列入附件：'+image);
 for(const [a,b] of Object.entries(c.publish.aliases||{}))if(!canonical(a)||!allowed(b))throw Error('来源别名路径无效：'+a);
 return c;
}
export const isReaderPage=(id,c)=>allowed(id)&&(id===c.home||(c.mode==='documents'?Boolean(c.documents[id]):id.startsWith('content/')&&id.endsWith('.md')&&Boolean(c.documents[id]))||c.publish.sources.includes(id));
export const isReaderAsset=(id,c)=>allowed(id)&&c.publish.assets.includes(id);
export const isPublishedSource=(id,c)=>allowed(id)&&c.publish.sources.includes(id);
export async function safeFile(directory,id){
 const filename=path.resolve(directory,id.startsWith('brand/')?'public/'+id:id);
 const actual=await fs.realpath(filename);
 const base=await fs.realpath(directory);
 if(actual!==filename||!actual.startsWith(base+path.sep)||!(await fs.stat(actual)).isFile())throw Error('文件越界或包含符号链接：'+id);
 return filename;
}
export async function walk(directory){
 const result=[];
 for(const e of await fs.readdir(directory,{withFileTypes:true}).catch(()=>[])){
  if(e.name.startsWith('.')||['node_modules','dist'].includes(e.name))continue;
  if(e.isSymbolicLink())throw Error('内容目录不得包含符号链接：'+e.name);
  const f=path.join(directory,e.name);if(e.isDirectory())result.push(...await walk(f));else if(e.isFile())result.push(f);
 }return result.sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
}
export function allLinks(source){
 const links=[];const visit=t=>{if(t.type==='link_open')links.push(t.attrGet('href'));if(t.type==='image')links.push(t.attrGet('src'));if(['html_inline','html_block'].includes(t.type))for(const tag of t.content.matchAll(/<(?:a|img|video|audio|source)\b[^>]*>/gi))for(const m of tag[0].matchAll(/\b(?:href|src|poster)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))links.push(m[1]??m[2]);t.children?.forEach(visit)};
 markdown.parse(source,{}).forEach(visit);return links.filter(Boolean);
}
export const localLinks=source=>allLinks(source).filter(v=>! /^(?:https?:|mailto:|data:|blob:|#)/i.test(v));
export function resolveLink(href,id,aliases={}){
 try{const url=new URL(href,'https://docpro.local/'+id.split('/').map(encodeURIComponent).join('/'));let target=decodeURIComponent(url.pathname).replace(/^\//,'');target=aliases[target]||target;target=target.replace(/:\d+(?:-\d+)?$/,'');return {id:target,anchor:decodeURIComponent(url.hash.slice(1))}}catch{return undefined}
}
export function resolvedFile(href,filename){
 try{
  const raw=href.split('#')[0].split('?')[0].replace(/:\d+(?:-\d+)?$/,'');
  return /^file:\/\//i.test(raw)?fileURLToPath(raw):path.resolve(path.dirname(filename),decodeURIComponent(raw));
 }catch{return undefined}
}
export async function inventory(directory=root){
 const config=await loadConfig(directory),files=new Map();
 const ids=[config.home,...Object.keys(config.documents).filter(id=>id.endsWith('.md')),...config.publish.sources,...config.publish.assets];
 for(const id of ids)files.set(id,await safeFile(directory,id));
 for(const [alias,target] of Object.entries(config.publish.aliases||{}))if(!files.has(target))throw Error('别名指向未发布资源：'+alias);
 for(const s of config.sections)if(!files.has(s.landing))throw Error('分类入口未发布：'+s.landing);
 return {files,aliases:config.publish.aliases||{},config};
}
export async function pages(directory=root,{snapshot,cached=new Map()}={}){
 const {files,config}=snapshot||await inventory(directory);
 return Promise.all([...files].filter(([id])=>isReaderPage(id,config)).map(async([id,filename])=>{
  if(cached.has(id))return cached.get(id);
  const source=await fs.readFile(filename,'utf8'),sourceOnly=id.startsWith('sources/'),identity=sourceOnly||id===config.home;
  const role=identity?{nav:{identity:true}}:config.documents[id];
  return {id,title:source.match(/^#\s+(.+)$/m)?.[1]||path.basename(id,'.md'),markdown:source,section:sourceOnly?'来源资料':id.split('/')[1],sourceOnly,presentation:{...role,headings:sourceHeadings(source).map(h=>({title:h.title,...(identity?{identity:true}:headingRole(h.title))}))},...(role.updated?{updated:role.updated}:{})};
 }));
}
export const mime=f=>({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.gif':'image/gif','.ico':'image/x-icon','.pdf':'application/pdf','.mp4':'video/mp4','.m4v':'video/mp4','.webm':'video/webm','.mov':'video/quicktime','.mp3':'audio/mpeg','.m4a':'audio/mp4','.wav':'audio/wav','.ogg':'audio/ogg','.json':'application/json','.md':'text/markdown;charset=utf-8','.zip':'application/zip','.bin':'application/octet-stream'}[path.extname(f).toLowerCase()]||'text/plain;charset=utf-8');
export const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
