type Pane='sidebar'|'outline';
export type PaneWidths=Record<Pane,number>;
export const paneLimits={sidebar:{min:240,max:420},outline:{min:180,max:360},contentMin:480};
const panes:Pane[]=['sidebar','outline'];
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
export function isSidebarDrawer(width:number){return width<=760}

// 宽度是本阅读器的设计边界，不是所有产品通用的标准尺寸。
export function fitPaneWidths(width:number,desired:PaneWidths,shown:Record<Pane,boolean>):PaneWidths{
 const result={sidebar:0,outline:0};
 for(const pane of panes)if(shown[pane])result[pane]=clamp(desired[pane],paneLimits[pane].min,paneLimits[pane].max);
 let excess=Math.max(0,result.sidebar+result.outline+paneLimits.contentMin-width);
 // 缩窄窗口先收文章目录，再收知识导航；不改写用户保存的宽度。
 for(const pane of ['outline','sidebar'] as Pane[]){
  const reduction=shown[pane]?Math.min(excess,result[pane]-paneLimits[pane].min):0;
  result[pane]-=reduction;excess-=reduction;
 }
 return result;
}

export function readPanePreferences(raw:string|null):Partial<PaneWidths>{
 try{const value=JSON.parse(raw||'{}'),result:Partial<PaneWidths>={};
  for(const pane of panes)if(typeof value?.[pane]==='number'&&Number.isFinite(value[pane]))result[pane]=clamp(value[pane],paneLimits[pane].min,paneLimits[pane].max);
  return result;
 }catch{return {}}
}

export function bindPaneResizers(app:HTMLElement,storageKey:string){
 const handles=Object.fromEntries(panes.map(pane=>[pane,document.getElementById('resize-'+pane)!])) as Record<Pane,HTMLElement>;
 let preferences:Partial<PaneWidths>={};
 try{preferences=readPanePreferences(localStorage.getItem(storageKey))}catch{}
 let effective:PaneWidths={sidebar:0,outline:0};
 let drag:{pane:Pane;pointer:number;startX:number;startWidth:number;latestX:number;moved:boolean;before:Partial<PaneWidths>}|undefined;
 let frame:number|undefined;
 const persist=()=>{try{localStorage.setItem(storageKey,JSON.stringify(preferences))}catch{}};
 const shown=()=>({sidebar:!isSidebarDrawer(innerWidth)&&!document.body.classList.contains('sidebar-collapsed'),outline:innerWidth>1000&&!document.body.classList.contains('outline-collapsed')});
 const drawerOpen=()=>document.body.classList.contains('nav-open')||document.body.classList.contains('outline-open');
 const maximum=(pane:Pane)=>Math.max(paneLimits[pane].min,Math.min(paneLimits[pane].max,app.clientWidth-paneLimits.contentMin-effective[pane==='sidebar'?'outline':'sidebar']));
 function refresh(){
  const visible=shown(),base=getComputedStyle(document.documentElement);
  effective=fitPaneWidths(app.clientWidth,{
   sidebar:preferences.sidebar??parseFloat(base.getPropertyValue('--sidebar-width')),
   outline:preferences.outline??parseFloat(base.getPropertyValue('--outline-width')),
  },visible);
  for(const pane of panes){
   // 窄屏抽屉宽度交由响应式CSS控制；收起面板时保留偏好供重新展开使用。
   if(visible[pane])app.style.setProperty('--'+pane+'-width',effective[pane]+'px');
   else app.style.removeProperty('--'+pane+'-width');
   const handle=handles[pane];
   const enabled=visible[pane]&&app.clientWidth>0&&!drawerOpen();
   handle.hidden=!enabled;
   handle.tabIndex=enabled?0:-1;
   if(enabled)handle.removeAttribute('aria-hidden');else handle.setAttribute('aria-hidden','true');
   handle.setAttribute('aria-valuemin',String(paneLimits[pane].min));
   handle.setAttribute('aria-valuemax',String(maximum(pane)));
   handle.setAttribute('aria-valuenow',String(Math.round(effective[pane])));
   handle.setAttribute('aria-valuetext',Math.round(effective[pane])+' 像素');
   handle.title='拖动调整宽度，双击恢复默认；方向键微调';
  }
 }
 function setWidth(pane:Pane,width:number){
  for(const other of panes)if(effective[other])preferences[other]=effective[other];
  preferences[pane]=clamp(width,paneLimits[pane].min,maximum(pane));refresh();
 }
 function move(){
  frame=undefined;if(!drag)return;
  const delta=drag.latestX-drag.startX;if(!drag.moved&&Math.abs(delta)<3)return;
  drag.moved=true;setWidth(drag.pane,drag.startWidth+delta);
 }
 function end(cancel=false){
  if(!drag)return;
  if(frame!==undefined){cancelAnimationFrame(frame);frame=undefined}
  const previous=drag;
  if(cancel)preferences=previous.before;else move();
  drag=undefined;delete document.body.dataset.resizingPane;
  handles[previous.pane].removeAttribute('data-dragging');
  if(handles[previous.pane].hasPointerCapture(previous.pointer))handles[previous.pane].releasePointerCapture(previous.pointer);
  refresh();if(!cancel&&previous.moved)persist();
 }
 for(const pane of panes){
  const handle=handles[pane];
  handle.onpointerdown=event=>{
   if(event.button!==0||!event.isPrimary||handle.tabIndex<0||drag)return;
   event.preventDefault();handle.setAttribute('data-pointer-focused','');handle.focus({preventScroll:true});
   drag={pane,pointer:event.pointerId,startX:event.clientX,latestX:event.clientX,startWidth:effective[pane],moved:false,before:{...preferences}};
   handle.setPointerCapture(event.pointerId);handle.setAttribute('data-dragging','');document.body.dataset.resizingPane=pane;
  };
  handle.onpointermove=event=>{if(drag?.pointer!==event.pointerId)return;drag.latestX=event.clientX;if(frame===undefined)frame=requestAnimationFrame(move)};
  handle.onpointerup=event=>{if(drag?.pointer===event.pointerId){drag.latestX=event.clientX;end()}};
  handle.onpointercancel=event=>{if(drag?.pointer===event.pointerId)end(true)};
  handle.onlostpointercapture=()=>end(true);
  handle.ondblclick=()=>{if(handle.tabIndex<0)return;delete preferences[pane];refresh();persist()};
  handle.onblur=()=>handle.removeAttribute('data-pointer-focused');
  handle.onkeydown=event=>{
   handle.removeAttribute('data-pointer-focused');
   if(handle.tabIndex<0||drag)return;
   const step=event.shiftKey?32:8;
   const value=event.key==='ArrowLeft'?effective[pane]-step:event.key==='ArrowRight'?effective[pane]+step:event.key==='Home'?paneLimits[pane].min:event.key==='End'?maximum(pane):undefined;
   if(value!==undefined){event.preventDefault();setWidth(pane,value);persist()}
   if(event.key==='Enter'){event.preventDefault();document.getElementById(pane==='sidebar'?'collapse-sidebar':'hide-outline')!.click()}
  };
 }
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&drag){event.preventDefault();end(true)}});
 window.addEventListener('blur',()=>end(true));
 window.addEventListener('resize',()=>{end(true);refresh()});
 new MutationObserver(()=>{if(drag&&(!shown()[drag.pane]||drawerOpen()))end(true);refresh()}).observe(document.body,{attributes:true,attributeFilter:['class']});
 new ResizeObserver(refresh).observe(app);
 refresh();
}
