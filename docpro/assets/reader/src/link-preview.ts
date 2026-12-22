import {crossingGap,linkLine,placePreview,type Box,type Point} from './preview-placement';
import type {LinkExcerpt} from './link-excerpt';
import type {Page} from './types';
import './link-preview.css';

interface Target {page:Page;anchor:string;path:string}
interface Options {
 article:HTMLElement;
 scroller:HTMLElement;
 resolve:(link:HTMLAnchorElement)=>Target|undefined;
 hint:(page:Page)=>void;
 read:(target:Target)=>Promise<LinkExcerpt|undefined>|undefined;
}
interface Visit {
 link:HTMLAnchorElement;target:Target;scroll:number;point?:Point;line?:Box;ready?:boolean;reading?:boolean;
}
const internal=(node:EventTarget|null)=>node instanceof Element?node.closest<HTMLAnchorElement>('a[href^="#/"]'):null;

export function bindLinkPreview({article,scroller,resolve,hint,read}:Options){
 const panel=document.createElement('aside');
 panel.className='link-preview';panel.hidden=true;panel.id='reader-link-preview';
 panel.setAttribute('aria-labelledby','preview-heading');
 panel.innerHTML='<div class="preview-head"><div class="preview-path"></div><a id="preview-heading" tabindex="-1"><span></span><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></a></div><div class="article preview-body" tabindex="-1"></div>';
 const path=panel.querySelector<HTMLElement>('.preview-path')!;
 const title=panel.querySelector<HTMLAnchorElement>('a')!;
 const body=panel.querySelector<HTMLElement>('.preview-body')!;
 document.body.append(panel);
 let visit:Visit|undefined,hover:HTMLAnchorElement|null=null;
 let warm=0,openTimer=0,leaveTimer=0,fadeTimer=0,crossTimer=0;
 let returning=false;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const focused=()=>!visit?.point&&(panel.contains(document.activeElement)||document.activeElement===visit?.link);
 function hide(){
  panel.hidden=true;panel.classList.remove('is-visible');body.replaceChildren();title.removeAttribute('href');
 }
 function close(animate=false){
  clearTimeout(crossTimer);clearTimeout(warm);clearTimeout(openTimer);clearTimeout(leaveTimer);clearTimeout(fadeTimer);
  const old=visit;visit=undefined;
  old?.link.removeAttribute('data-preview-open');
  old?.link.removeAttribute('aria-controls');
  if(animate&&!panel.hidden&&!reduced.matches){
   panel.classList.remove('is-visible');fadeTimer=window.setTimeout(hide,100);
  }else hide();
 }
 function dismiss(){
  const origin=visit?.link,restore=panel.contains(document.activeElement);
  close();
  if(restore&&origin?.isConnected){
   returning=true;origin.focus({preventScroll:true});returning=false;
  }
 }
 function leave(){
  clearTimeout(leaveTimer);
  if(!visit||focused())return;
  if(panel.hidden){close();return}
  leaveTimer=window.setTimeout(()=>close(true),180);
 }
 function present(v:Visit,excerpt:LinkExcerpt){
  const vv=window.visualViewport;
  const left=vv?.offsetLeft??0,top=vv?.offsetTop??0;
  const bounds=scroller.getBoundingClientRect();
  const view={left:Math.max(left,bounds.left),top:Math.max(top,bounds.top),
   right:Math.min(bounds.right,left+(vv?.width??innerWidth)),bottom:Math.min(bounds.bottom,top+(vv?.height??innerHeight))};
  const line=linkLine([...v.link.getClientRects()],view,v.point);
  if(!line||view.right-view.left<200)return;
  v.line=line;
  const style=getComputedStyle(article);
  panel.style.setProperty('--preview-size',style.fontSize);
  body.style.setProperty('--article-size',style.fontSize);
  body.style.setProperty('--article-scale',style.getPropertyValue('--article-scale'));
  panel.style.maxWidth=Math.min(520,view.right-view.left-24)+'px';
  panel.style.maxHeight=Math.min(440,(vv?.height??innerHeight)*.52,view.bottom-view.top-24)+'px';
  path.textContent=v.target.path;
  title.setAttribute('href',v.link.getAttribute('href')!);title.firstElementChild!.textContent=excerpt.title;
  body.replaceChildren(excerpt.body);
  panel.hidden=false;
  // 路径保留两端，让文件名和最外层目录都可辨认。
  if(path.scrollWidth>path.clientWidth){
   const letters=Array.from(v.target.path);
   const short=(n:number)=>letters.slice(0,Math.floor(n/2)).join('')+'…'+letters.slice(-Math.ceil(n/2)).join('');
   let low=1,high=letters.length;
   while(high-low>1){
    const mid=(low+high)>>1;path.textContent=short(mid);
    if(path.scrollWidth>path.clientWidth)high=mid;else low=mid;
   }
   path.textContent=short(low);
  }
  const pos=placePreview(view,article.getBoundingClientRect(),line,panel.offsetWidth,panel.offsetHeight);
  if(!pos){hide();return}
  panel.style.maxHeight=Math.min(parseFloat(panel.style.maxHeight),pos.maxHeight)+'px';
  panel.style.left=pos.left+'px';panel.style.top=pos.top+'px';
  body.scrollTop=0;
  v.link.setAttribute('data-preview-open','');
  v.link.setAttribute('aria-controls',panel.id);
  panel.classList.add('is-visible');
 }
 function showIfCached(id:string){
  const v=visit;
  if(!v?.ready||v.reading||v.target.page.id!==id||!v.link.isConnected)return;
  const pending=read(v.target);
  if(!pending)return;
  v.reading=true;
  void pending.then(excerpt=>{
   if(excerpt&&visit===v&&v.link.isConnected&&!document.hidden)present(v,excerpt);
  }).catch(()=>{if(visit===v)close()});
 }
 function begin(link:HTMLAnchorElement,point?:Point){
  if(visit?.link===link){clearTimeout(leaveTimer);leaveTimer=0;return}
  close();
  const target=resolve(link);
  if(!target)return;
  if(point)warm=window.setTimeout(()=>hint(target.page),120);
  else hint(target.page);
  // 保留导航区的预取，预览只属于正文。
  if(!article.contains(link)||link.closest('.diagram-frame,[download]')||link.querySelector('img')||
    document.fullscreenElement||document.querySelector('dialog[open]'))return;
  const v:Visit={link,target,point,scroll:scroller.scrollTop};visit=v;
  openTimer=window.setTimeout(()=>{
   if(visit!==v)return;
   v.ready=true;showIfCached(target.page.id);
  },400);
 }
 document.addEventListener('pointerover',e=>{
  if(e.pointerType!=='mouse'||e.buttons||panel.contains(e.target as Node))return;
  const link=internal(e.target);
  if(!link||link===internal(e.relatedTarget))return;
  hover=link;
  if(focused())return;
  // 从原句斜穿另一条引用进入浮窗时，不因那一次 pointerover 切换目标。
  const point={x:e.clientX,y:e.clientY};
  if(visit?.line&&visit.link!==link&&crossingGap(visit.line,panel.getBoundingClientRect(),point)){
   crossTimer=window.setTimeout(()=>{if(hover===link)begin(link,point)},120);
  }else begin(link,point);
 });
 document.addEventListener('pointerout',e=>{
  const link=internal(e.target);
  if(!link||link!==hover||link===internal(e.relatedTarget))return;
  hover=null;clearTimeout(crossTimer);clearTimeout(warm);
  if(visit?.link===link)leave();
 });
 document.addEventListener('pointermove',e=>{
  if(!visit?.point||e.buttons)return;
  if(hover===visit.link&&!visit.line)visit.point={x:e.clientX,y:e.clientY};
  else if(visit.line&&leaveTimer&&crossingGap(visit.line,panel.getBoundingClientRect(),e))leave();
 });
 panel.addEventListener('pointerenter',()=>{clearTimeout(leaveTimer);leaveTimer=0});
 panel.addEventListener('pointerleave',e=>{if(!e.buttons)leave()});
 document.addEventListener('pointerup',e=>{
  if(visit?.point&&!panel.hidden&&!panel.contains(e.target as Node)&&!hover)leave();
 });
 document.addEventListener('pointerdown',e=>{
  if(visit&&!panel.contains(e.target as Node))close();
 },true);
 document.addEventListener('focusin',e=>{
  if(returning||panel.contains(e.target as Node))return;
  const link=internal(e.target);
  if(link?.matches(':focus-visible'))begin(link);
  else if(visit&&link!==visit.link)close();
 });
 document.addEventListener('focusout',e=>{
  if(!visit||returning||e.relatedTarget===visit.link||panel.contains(e.relatedTarget as Node))return;
  if(e.target===visit.link||panel.contains(e.target as Node))close();
 });
 document.addEventListener('keydown',e=>{
  if(!visit)return;
  if(e.key==='Escape'){
   if(panel.hidden){close();return}
   e.preventDefault();e.stopPropagation();dismiss();return;
  }
  if(panel.hidden)return;
  if(e.target===visit.link&&e.key==='Tab'&&!e.shiftKey){
   e.preventDefault();visit.point=undefined;clearTimeout(leaveTimer);title.focus({preventScroll:true});return;
  }
  if(e.target!==title)return;
  if(e.key==='Tab'){
   if(e.shiftKey)e.preventDefault();
   dismiss();return;
  }
  const step:Record<string,number>={ArrowDown:40,ArrowUp:-40,PageDown:body.clientHeight*.9,PageUp:-body.clientHeight*.9,Home:-body.scrollHeight,End:body.scrollHeight};
  if(Object.hasOwn(step,e.key)){e.preventDefault();body.scrollTop+=step[e.key]}
 },true);
 const reset=()=>{hover=null;close()};
 scroller.addEventListener('docpro:navigate',reset);
 // 浏览器聚焦远处的链接时，滚动事件可能晚于 focusin/pointerover 到达。
 scroller.addEventListener('scroll',()=>{if(visit?.scroll!==scroller.scrollTop)reset()},{passive:true});
 window.addEventListener('resize',reset);
 window.addEventListener('blur',reset);
 window.addEventListener('pagehide',reset);
 document.addEventListener('visibilitychange',reset);
 document.addEventListener('fullscreenchange',reset);
 return showIfCached;
}
