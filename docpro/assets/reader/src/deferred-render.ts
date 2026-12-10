/** 屏外内容不抢首屏；一次只处理一项，切换文档后取消排队并拒绝旧异步结果。 */
export function renderWhenVisible(container:HTMLElement,items:readonly HTMLElement[],render:(item:HTMLElement,isCurrent:()=>boolean)=>Promise<void>):()=>void{
 let disposed=false,running=false,timer:ReturnType<typeof setTimeout>|undefined;
 const pending:HTMLElement[]=[],queued=new Set<HTMLElement>();
 const isCurrent=()=>!disposed&&container.isConnected;
 const schedule=()=>{if(!disposed&&!running&&timer===undefined&&pending.length)timer=setTimeout(()=>{timer=undefined;void next()},0)};
 const next=async()=>{
  if(!isCurrent())return;
  const item=pending.shift();if(!item)return;
  running=true;
  try{await render(item,isCurrent)}finally{running=false;schedule()}
 };
 const enqueue=(item:HTMLElement)=>{if(!disposed&&!queued.has(item)){queued.add(item);pending.push(item);schedule()}};
 let observer:IntersectionObserver|undefined;
 if(typeof IntersectionObserver==='function'){
  const targets=new Map<Element,HTMLElement>();
  observer=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){const item=targets.get(entry.target);if(item){observer!.unobserve(entry.target);enqueue(item)}}
  },{root:container.closest('#document-scroll'),rootMargin:'320px 0px'});
  for(const item of items){const target=item.closest('.diagram-frame')||item;targets.set(target,item);observer.observe(target)}
 }else for(const item of items)enqueue(item);
 return ()=>{disposed=true;observer?.disconnect();if(timer!==undefined)clearTimeout(timer);pending.length=0};
}
