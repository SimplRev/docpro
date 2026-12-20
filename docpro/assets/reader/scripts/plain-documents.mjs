/** Read-only directory adapter. Generated pages never enter the source directory. */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {allLinks,resolveLink,mime} from './content.mjs';

const text=value=>value.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const label=value=>text(value).replace(/[\\`*_[\]]/g,'\\$&');
const href=id=>'/'+id.split('/').map(encodeURIComponent).join('/');
const markdownFile=id=>/\.(md|markdown)$/i.test(id);
const codeFile=id=>/\.(?:py|pyc|js|mjs|cjs|ts|tsx|jsx|java|go|rs|c|h|cpp|hpp|sh|bash|zsh|ps1|bat|cmd|toml|ya?ml|json|lock|conf|service)$/i.test(id);
export function documentIgnore(value=[]){
 if(!Array.isArray(value))throw Error('ignore 必须是相对路径列表');
 return [...new Set(value.map(entry=>{
  if(typeof entry!=='string'||!entry||entry.startsWith('/')||entry.includes('\\'))throw Error('ignore 必须使用相对路径');
  entry=entry.replace(/^\.\//,'').replace(/\/+$/,'');
  if(entry.split('/').some(p=>!p||p==='.'||p==='..')||/[\x00-\x1f]|^[A-Za-z]:/.test(entry))throw Error('ignore 路径无效');
  return entry;
 }))];
}
// Only an explicit project opt-in may request source inspection.
async function noteIcons(files,tree,id){
 const key='src/docpro-icons.json',file=files.get(key);
 if(!file)return;
 let config;
 try{config=JSON.parse(await fs.readFile(file,'utf8'))}catch{return}
 if(config?.project!==id||config?.icons!=='douyin-source')return;
 files.delete(key);
 async function visit(nodes){
  for(const node of nodes){
   if(node.kind==='folder'){await visit(node.children);continue}
   if(!markdownFile(node.id))continue;
   const handle=await fs.open(files.get(node.id),'r');
   try{
    const buffer=Buffer.alloc(8192);
    const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
    const lines=buffer.subarray(0,bytesRead).toString('utf8').split(/\r?\n/);
    if(bytesRead===buffer.length)lines.pop();
    const [first='',second='']=lines.map(s=>s.trim()).filter(Boolean);
    const source=first.startsWith('# ')?second:first;
    const links=[...source.matchAll(/https:\/\/www\.douyin\.com\/(video|note|article)\/\d{15,22}(?=[\s)?#\]>]|$)/g)];
    node.mediaIcon=source.startsWith('>')&&links.length&&links.every(m=>m[1]==='video')?'video':'image';
   }finally{await handle.close()}
  }
 }
 await visit(tree);
}

export async function plainDocuments(directory,{id,title,ignore=[],metadataOnly=false}={}){
 directory=await fs.realpath(directory);
 ignore=documentIgnore(ignore);
 id ||= 'documents-'+crypto.createHash('sha256').update(directory).digest('hex').slice(0,20);
 title ||= path.basename(directory);
 const files=new Map(),docs=[],aliases={},warnings=[];
 const entries=await fs.readdir(directory);
 let prefix='docpro-generated';while(entries.includes(prefix))prefix+='-';
 const synthetic=key=>prefix+'/'+crypto.createHash('sha256').update(key).digest('hex')+'.md';
 const home=synthetic('home'),documents={};
 function page(pageId,name,source,generated=false){
  docs.push({id:pageId,title:name,markdown:source,section:'documents',generated,
   presentation:{order:docs.length,displayTitle:name,nav:{identity:true},headings:[]}});
  documents[pageId]={order:docs.length,displayTitle:name,nav:{identity:true}};
 }
 async function visit(folder,relative='',navigation=true){
  const nodes=[];
  const children=(await fs.readdir(folder,{withFileTypes:true})).filter(e=>!e.name.startsWith('.')&&!['node_modules','dist','__pycache__'].includes(e.name));
  children.sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory())||a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
  for(const entry of children){
   const rel=relative+entry.name,filename=path.join(folder,entry.name);
   if(ignore.some(item=>rel===item||rel.startsWith(item+'/')))continue;
   if(entry.isSymbolicLink()){warnings.push('跳过符号链接：'+rel);continue}
   if(entry.isDirectory()){
    const visible=navigation&&!['src','scripts','tests','agent-notes'].includes(entry.name);
    const children=await visit(filename,rel+'/',visible);
    if(!visible)continue;
    nodes.push({id:rel+'/',title:entry.name,kind:'folder',children});
   }else if(entry.isFile()){
    files.set(rel,filename);
    if(!navigation||codeFile(rel))continue;
    const pageId=markdownFile(rel)?rel:synthetic('file:'+rel);
    if(markdownFile(rel))page(pageId,entry.name.replace(/\.(md|markdown)$/i,''),metadataOnly?undefined:await fs.readFile(filename,'utf8'));
    else{
     const url=href(rel),type=mime(filename);
     const body=type.startsWith('image/')?`![${label(entry.name)}](${url})`:
      type.startsWith('audio/')?`<audio controls src="${url}"></audio>`:
      type.startsWith('video/')?`<video controls src="${url}"></video>`:`[打开 ${label(entry.name)}](${url})`;
     page(pageId,entry.name,`# ${label(entry.name)}\n\n${body}\n`,true);
    }
    nodes.push({id:rel,title:entry.name,kind:'document',pageId,children:[]});
   }
  }
  return nodes;
 }
 function listing(name,nodes){return `# ${label(name)}\n\n`+nodes.map(n=>`- [${label(n.title)}](${n.kind==='folder'?'#docpro-folder='+encodeURIComponent(n.id):href(n.pageId)})`).join('\n')+'\n'}
 const tree=await visit(directory);await noteIcons(files,tree,id);page(home,title,listing(title,tree),true);
 aliases['']=home;
 const documentIds=new Set(docs.map(d=>d.id));
 const config={schemaVersion:1,mode:'documents',ignore,project:{id,title,logo:''},home,sections:[],documents,tree,
  publish:{sources:[],assets:[...files.keys()].filter(f=>!documentIds.has(f)),aliases}};
 const known=new Set([...files.keys(),...docs.map(d=>d.id)]);
 for(const doc of metadataOnly?[]:docs)for(const link of allLinks(doc.markdown)){
  if(/^(?:https?:|mailto:|data:|blob:)/i.test(link))continue;
  const target=resolveLink(link,doc.id,aliases);
  if(!target||!known.has(target.id))warnings.push(doc.id+': 未找到本地引用 '+link);
 }
 return {config,docs,files,aliases,warnings:[...new Set(warnings)]};
}
