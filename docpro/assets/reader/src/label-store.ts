import {applyEdit,initial,offlineKeys,type Edit,type Labels} from './document-labels.ts';
import type {DocproRuntime,Payload} from './types';

export function labelStore(runtime:DocproRuntime|undefined,payload:Payload,ids:string[],notice:(message:string)=>void){
 const endpoint=runtime&&runtime.apiBase+'/projects/'+encodeURIComponent(runtime.projectId)+'/labels';
 const storageKey='docpro:'+payload.config.project.id+':labels-v1';
 let memory:Labels|undefined;
 async function remote(edit?:Edit):Promise<Labels>{
  const data=edit?{
   document:edit.doc,resetFilter:edit.resetFilter,
   mark:edit.mark&&{expect:edit.mark.before.rev,next:edit.mark.after},
   filter:edit.filter&&{expect:edit.filter.before.rev,next:edit.filter.after}
  }:{};
  const response=await fetch(endpoint!,{method:'POST',credentials:'same-origin',cache:'no-store',
   keepalive:true,signal:AbortSignal.timeout(8000),
   headers:{'X-Docpro-Token':runtime!.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!response.ok)throw Error('文档标记未保存');
  return response.json();
 }
 function local(edit?:Edit):Labels{
  if(memory){
   const next=edit?applyEdit(memory,edit):memory;
   if(!next)throw Error('版本冲突');
   return memory=next;
  }
  const keys=offlineKeys(payload,ids),state=initial();
  let raw:string|null;
  try{raw=localStorage.getItem(storageKey)}
  catch{raw=null;memory=state;notice('浏览器存储受限，标记和筛选仅本页有效')}
  const stored:Labels=raw?JSON.parse(raw):initial();
  state.filter=stored.filter;
  const aliases=new Map<string,string[]>();
  for(const [old,to] of Object.entries(payload.aliases||{})){
   if(keys.has(to)&&!keys.has(old)&&!Object.hasOwn(payload.assets,old)&&stored.marks['path:'+old]){
    aliases.set(to,[...(aliases.get(to)||[]),'path:'+old]);
   }
  }
  for(const [id,key] of keys){
   const old=aliases.get(id);
   if(!stored.marks[key]&&old?.length===1){
    stored.marks[key]=stored.marks[old[0]];delete stored.marks[old[0]];
   }
   if(stored.marks[key])state.marks[id]=stored.marks[key];
  }
  if(!edit)return state;
  const next=applyEdit(state,edit);
  if(!next)throw Error('记录已更新');
  if(edit.doc&&edit.mark)stored.marks[keys.get(edit.doc)!]=edit.mark.after;
  stored.filter=next.filter;
  try{localStorage.setItem(storageKey,JSON.stringify(stored))}
  catch{memory=next;notice('浏览器存储受限，标记和筛选仅本页有效')}
  return next;
 }
 return (edit?:Edit):Promise<Labels>=>{
  if(runtime)return remote(edit);
  if(navigator.locks)return navigator.locks.request(storageKey,()=>local(edit));
  return Promise.resolve().then(()=>local(edit));
 };
}
