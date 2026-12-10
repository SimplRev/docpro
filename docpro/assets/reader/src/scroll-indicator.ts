export function calculateScrollThumb(viewport:number,content:number,scrollTop:number,inset=0){
 const size=Number.isFinite(viewport)?Math.max(0,viewport):0;
 const total=Number.isFinite(content)?Math.max(size,content):size;
 const overflow=total-size;
 if(!size||overflow<=1)return {start:0,end:size,scrollable:false};
 const position=Number.isFinite(scrollTop)?Math.min(overflow,Math.max(0,scrollTop)):0;
 const pad=Math.min(inset,Math.max(0,(size-1)/2)),track=size-2*pad;
 const length=Math.min(track,Math.max(48,track*size/total));
 const start=pad+(track-length)*(position/overflow);
 return {start,end:start+length,scrollable:true};
}

// 滚动位置和滑槽操作只绑定对应文档栏，不接管分栏事件。
export function bindScrollIndicator(scroller:HTMLElement,indicator:HTMLElement,content:HTMLElement,interactive=false,label='正文滚动位置',inset=0):void{
 let frame:number|undefined;
 function refresh(){
  frame=undefined;
  const visible=!!scroller.getClientRects().length&&!!indicator.getClientRects().length;
  const viewport=visible?scroller.clientHeight:0;
  const thumb=calculateScrollThumb(viewport,scroller.scrollHeight,scroller.scrollTop,inset);
  const offset=visible?Math.max(0,scroller.getBoundingClientRect().top+scroller.clientTop-indicator.getBoundingClientRect().top):0;
  indicator.style.setProperty('--scroll-start',`${offset+thumb.start}px`);
  indicator.style.setProperty('--scroll-end',`${offset+thumb.end}px`);
  indicator.style.setProperty('--scroll-track-start',`${offset}px`);
  indicator.style.setProperty('--scroll-track-end',`${offset+viewport}px`);
  indicator.dataset.scrollable=String(thumb.scrollable);
  if(interactive){
   indicator.tabIndex=thumb.scrollable?0:-1;
   indicator.setAttribute('aria-disabled',String(!thumb.scrollable));
   indicator.setAttribute('aria-valuemax',String(Math.max(0,scroller.scrollHeight-viewport)));
   indicator.setAttribute('aria-valuenow',String(Math.round(scroller.scrollTop)));
  }
 }
 function schedule(){if(frame===undefined)frame=requestAnimationFrame(refresh)}
 scroller.addEventListener('scroll',schedule,{passive:true});
 window.addEventListener('resize',schedule,{passive:true});
 const resize=new ResizeObserver(schedule);
 for(const element of new Set([scroller,content,indicator]))resize.observe(element);
 new MutationObserver(schedule).observe(content,{childList:true,characterData:true,subtree:true});
 if(interactive)bindScrollControls(scroller,indicator,label,inset);
 refresh();
}

function bindScrollControls(scroller:HTMLElement,indicator:HTMLElement,label:string,inset:number){
 let animation:number|undefined;
 let drag:{id:number;startY:number;offset:number;moved:boolean}|undefined;
 const maximum=()=>Math.max(0,scroller.scrollHeight-scroller.clientHeight);
 const clamp=(top:number)=>Math.min(maximum(),Math.max(0,top));
 const trackY=(clientY:number)=>clientY-scroller.getBoundingClientRect().top-scroller.clientTop;
 const position=(y:number)=>{
  const viewport=scroller.clientHeight,first=calculateScrollThumb(viewport,scroller.scrollHeight,0,inset);
  const travel=viewport-first.start-first.end;
  // 极短轨道可能不足最小条长；仍保留上下端输入，不产生除零。
  return clamp((travel>0?(y-(first.start+first.end)/2)/travel:y/Math.max(1,viewport))*maximum());
 };
 const intent=()=>scroller.dispatchEvent(new Event('docpro:scrollintent'));
 function cancel(){if(animation!==undefined)cancelAnimationFrame(animation);animation=undefined}
 function slide(top:number){
  cancel();const from=scroller.scrollTop,target=clamp(top);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){scroller.scrollTop=target;return}
  const started=performance.now();
  const step=(now:number)=>{
   const t=Math.min(1,Math.max(0,(now-started)/200)),ease=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
   scroller.scrollTop=from+(target-from)*ease;
   animation=t<1?requestAnimationFrame(step):undefined;
  };
  animation=requestAnimationFrame(step);
 }
 function release(){
  if(!drag)return;const id=drag.id;drag=undefined;delete indicator.dataset.dragging;
  if(indicator.hasPointerCapture(id))indicator.releasePointerCapture(id);
 }
 indicator.dataset.interactive='';indicator.removeAttribute('aria-hidden');
 indicator.setAttribute('role','scrollbar');indicator.setAttribute('aria-label',label);
 indicator.setAttribute('aria-controls',scroller.id);indicator.setAttribute('aria-orientation','vertical');indicator.setAttribute('aria-valuemin','0');
 indicator.addEventListener('pointerdown',event=>{
  if(event.button!==0||indicator.dataset.scrollable!=='true')return;
  event.preventDefault();cancel();intent();indicator.focus({preventScroll:true});
  const y=trackY(event.clientY),thumb=calculateScrollThumb(scroller.clientHeight,scroller.scrollHeight,scroller.scrollTop,inset);
  const onThumb=y>=thumb.start&&y<=thumb.end;
  drag={id:event.pointerId,startY:event.clientY,offset:onThumb?y-(thumb.start+thumb.end)/2:0,moved:false};
  indicator.dataset.dragging='';indicator.setPointerCapture(event.pointerId);
  if(!onThumb)slide(position(y));
 });
 indicator.addEventListener('pointermove',event=>{
  if(!drag||event.pointerId!==drag.id)return;
  if(!drag.moved&&Math.abs(event.clientY-drag.startY)<3)return;
  drag.moved=true;cancel();scroller.scrollTop=position(trackY(event.clientY)-drag.offset);
 });
 indicator.addEventListener('pointerup',event=>{if(drag?.id===event.pointerId)release()});
 indicator.addEventListener('pointercancel',()=>{cancel();release()});
 indicator.addEventListener('lostpointercapture',()=>{if(drag){cancel();release()}});
 indicator.addEventListener('keydown',event=>{
  if(event.key==='Escape'){cancel();release();return}
  if(indicator.dataset.scrollable!=='true')return;
  const step=scroller.clientHeight*.85;
  const targets:Record<string,number>={ArrowUp:scroller.scrollTop-40,ArrowDown:scroller.scrollTop+40,PageUp:scroller.scrollTop-step,PageDown:scroller.scrollTop+step,Home:0,End:maximum(),' ':scroller.scrollTop+step*(event.shiftKey?-1:1)};
  if(!(event.key in targets))return;event.preventDefault();intent();slide(targets[event.key]);
 });
 for(const name of ['wheel','touchstart'])scroller.addEventListener(name,cancel,{passive:true});
 indicator.addEventListener('wheel',event=>{cancel();intent();scroller.scrollTop=clamp(scroller.scrollTop+event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?scroller.clientHeight:1));event.preventDefault()},{passive:false});
 // 新的导航或阅读输入先打断旧滑动，不能让旧动画抢回滚动位置。
 scroller.addEventListener('docpro:navigate',()=>{cancel();release()});
 document.addEventListener('pointerdown',cancel,{capture:true,passive:true});
 document.addEventListener('keydown',cancel,{capture:true});
 window.addEventListener('resize',()=>{cancel();release()},{passive:true});
}
