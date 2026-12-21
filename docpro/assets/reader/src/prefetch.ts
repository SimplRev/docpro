export interface PrefetchPage {id:string;bytes:number}
interface PageStore {load(id:string):Promise<string>;has(id:string):boolean}
/** 只取一层明确入口；没有入口的目录不向孙节点递归。 */
export function directPageIds(nodes:readonly {pageId?:string}[]):string[]{return [...new Set(nodes.flatMap(node=>node.pageId?[node.pageId]:[]))]}
export function prefetchAllowed():boolean{
 const connection=(navigator as Navigator&{connection?:{saveData?:boolean;effectiveType?:string}}).connection;
 return !document.hidden&&!connection?.saveData&&!['slow-2g','2g'].includes(connection?.effectiveType||'');
}
/** 仅缓存正文，不渲染；后台最多一个请求，前台直接调用 store.load 不排此队列。 */
export function createPrefetcher(store:PageStore,onCached?:(id:string)=>void){
 let queue:PrefetchPage[]=[],active:PrefetchPage|undefined,disposed=false;
 let idle:number|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 const cancelSchedule=()=>{if(idle!==undefined)cancelIdleCallback(idle);if(timer!==undefined)clearTimeout(timer);idle=undefined;timer=undefined};
 const bound=(pages:readonly PrefetchPage[])=>{
  let bytes=active?.bytes||0;const selected:PrefetchPage[]=[],seen=new Set(active?[active.id]:[]);
  for(const page of pages){
   if(selected.length+(active?1:0)>=8)break;
   if(seen.has(page.id)||store.has(page.id)||!Number.isFinite(page.bytes)||page.bytes<0||bytes+page.bytes>512*1024)continue;
   seen.add(page.id);bytes+=page.bytes;selected.push(page);
  }
  return selected;
 };
 const run=()=>{
  idle=undefined;timer=undefined;if(disposed||active||!prefetchAllowed())return;
  let page=queue.shift();while(page&&store.has(page.id))page=queue.shift();if(!page)return;
  active=page;
  const {id}=page;
  void store.load(id).then(()=>{if(!disposed)onCached?.(id)}).catch(()=>{/* 后台失败不打断阅读；正式打开仍可重试。 */}).finally(()=>{active=undefined;schedule()});
 };
 const schedule=(urgent=false)=>{
  if(disposed||active||idle!==undefined||timer!==undefined||!queue.length||!prefetchAllowed())return;
  if(!urgent&&typeof requestIdleCallback==='function')idle=requestIdleCallback(run,{timeout:1500});
  else timer=setTimeout(run,urgent?0:80);
 };
 const visible=()=>schedule();document.addEventListener('visibilitychange',visible);
 return {
  reset(){queue=[];cancelSchedule()},
  plan(pages:readonly PrefetchPage[]){queue=bound(pages);cancelSchedule();schedule()},
  hint(page:PrefetchPage){queue=bound([page,...queue]);cancelSchedule();schedule(true)},
  dispose(){disposed=true;queue=[];cancelSchedule();document.removeEventListener('visibilitychange',visible)},
 };
}
