import type {Payload,SearchText} from './types';

async function readText(src:string):Promise<unknown>{
 if(!/^(?:page|search)-chunks\/[a-f0-9]{64}\.js$/.test(src))throw Error('文档分块路径无效');
 const script=document.createElement('script');
 try{
  await new Promise<void>((resolve,reject)=>{
   const timer=setTimeout(()=>{script.onload=script.onerror=null;reject(Error('文档加载超时，请重试'))},30000);
   script.onload=()=>{clearTimeout(timer);resolve()};
   script.onerror=()=>{clearTimeout(timer);reject(Error('文档加载失败，请重试'))};
   script.src=new URL(src,document.baseURI).href;document.head.append(script);
  });
  const result=window.DOCPRO_TEXT?.[src];
  if(result===undefined)throw Error('文档分块内容缺失');
  return result;
 }finally{script.remove();if(window.DOCPRO_TEXT)delete window.DOCPRO_TEXT[src]}
}

/** 只缓存正文：最近使用的32页且约2MiB；搜索单独按需加载，不写回目录元数据。 */
export function createPageStore(payload:Payload){
 const pages=new Map(payload.pages.map(page=>[page.id,page]));
 const cache=new Map<string,string>(),pending=new Map<string,Promise<string>>();
 let size=0,search:Promise<SearchText[]>|undefined;
 function save(id:string,body:string){
  const bytes=body.length*2;if(bytes>2*1024*1024)return;
  cache.set(id,body);size+=bytes;
  while(cache.size>32||size>2*1024*1024){const [old,text]=cache.entries().next().value!;cache.delete(old);size-=text.length*2}
 }
 function load(id:string):Promise<string>{
  const page=pages.get(id);if(!page)return Promise.reject(Error('文档不存在'));
  if(page.markdown!==undefined)return Promise.resolve(page.markdown);
  const cached=cache.get(id);
  if(cached!==undefined){cache.delete(id);cache.set(id,cached);return Promise.resolve(cached)}
  let request=pending.get(id);
  if(!request){
   request=(async()=>{
    if(!page.body)throw Error('文档正文缺失');
    let body:unknown;
    if(payload.live){
     if(page.body.src!=='live/document/'+encodeURIComponent(id))throw Error('文档正文路径无效');
     const response=await fetch(new URL(page.body.src,document.baseURI),{cache:'no-store'});
     if(!response.ok)throw Error('文档读取失败，请刷新重试');body=await response.text();
    }else{
     if(!page.body.src.startsWith('page-chunks/'))throw Error('文档正文缺失');
     body=await readText(page.body.src);
    }
    if(typeof body!=='string')throw Error('文档正文格式无效');
    save(id,body);return body;
   })().finally(()=>pending.delete(id));
   pending.set(id,request);
  }
  return request;
 }
 function loadSearch():Promise<SearchText[]>{
  if(!search)search=(async()=>{
   if(!payload.search){
    if(payload.pages.some(page=>page.markdown===undefined))throw Error('搜索索引缺失');
    const {markdownSearchText}=await import('./search');
    return payload.pages.map(page=>({id:page.id,text:markdownSearchText(page.markdown||'')}));
   }
   let entries:unknown;
   if(payload.live){
    if(payload.search.src!=='live/search')throw Error('搜索路径无效');
    const response=await fetch(new URL(payload.search.src,document.baseURI),{cache:'no-store'});
    if(!response.ok)throw Error('搜索读取失败，请刷新重试');entries=await response.json();
   }else{
    if(!payload.search.src.startsWith('search-chunks/'))throw Error('搜索分块路径无效');
    entries=await readText(payload.search.src);
   }
   if(!Array.isArray(entries)||new Set(entries.map(entry=>entry?.id)).size!==entries.length||!entries.every(entry=>{
    if(!entry||typeof entry.id!=='string'||typeof entry.text!=='string')return false;
    if(!entry.assetId)return pages.has(entry.id);
    return payload.assets?.[entry.assetId]?.mime==='application/pdf'&&typeof entry.title==='string'&&Number.isInteger(entry.page)&&entry.page>0&&entry.id===`pdf:${entry.assetId}:${entry.page}`;
   })||entries.filter(entry=>!entry.assetId).length!==pages.size)throw Error('搜索索引格式无效');
   return entries as SearchText[];
  })().catch(error=>{search=undefined;throw error});
  return search;
 }
 return {load,loadSearch,has:(id:string)=>pages.get(id)?.markdown!==undefined||cache.has(id)};
}
