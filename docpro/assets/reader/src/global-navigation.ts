import type {DocproRuntime,GlobalNavNode,GlobalRegistry} from './types';

// 独立导出不接触本机服务；注入的能力只在同源回环地址启用。
export function localRuntime(value:unknown,href:string):DocproRuntime|undefined{
 const url=new URL(href),runtime=value as Partial<DocproRuntime>|undefined;
 if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname))return;
 if(!runtime||typeof runtime.projectId!=='string'||!runtime.projectId||runtime.apiBase!=='/api'||typeof runtime.token!=='string'||!runtime.token)return;
 return {projectId:runtime.projectId,apiBase:runtime.apiBase,token:runtime.token};
}
export function projectURL(node:GlobalNavNode,base:string):string|undefined{
 if(node.child.length||node.available!==true||!node.projectId||!node.path||!node.url)return;
 try{const target=new URL(node.url,base),origin=new URL(base);if(target.origin===origin.origin&&['http:','https:'].includes(target.protocol)&&!target.username&&!target.password)return target.href}catch{}
}
export function readRegistry(value:unknown):GlobalRegistry{
 const registry=value as GlobalRegistry;
 if(!registry||registry.schemaVersion!==1||!Array.isArray(registry.nodes))throw new Error('导航注册表格式无效');
 const nodes=(items:GlobalNavNode[],depth=0):GlobalNavNode[]=>{
  if(depth>20)throw new Error('导航层级过深');
  const ids=new Set<string>();
  return items.map(node=>{
   if(!node||!/^\d{2}$/.test(node.id)||node.id==='00'||ids.has(node.id)||typeof node.name!=='string'||typeof node.desc!=='string'||!Array.isArray(node.child))throw new Error('导航节点格式无效');
   ids.add(node.id);return {...node,child:nodes(node.child,depth+1)};
  }).sort((a,b)=>a.id.localeCompare(b.id));
 };
 return {schemaVersion:1,nodes:nodes(registry.nodes),lastProject:typeof registry.lastProject==='string'?registry.lastProject:null};
}
export function clampPanel(anchor:{left:number;top:number},size:{width:number;height:number},viewport:{width:number;height:number}){
 return {left:Math.max(8,Math.min(anchor.left-size.width,viewport.width-size.width-8)),top:Math.max(8,Math.min(anchor.top,viewport.height-size.height-8))};
}
export function currentProjectPath(nodes:GlobalNavNode[],projectId:string):GlobalNavNode[]{
 for(const node of nodes){
  if(!node.child.length&&node.available===true&&node.projectId===projectId)return [node];
  const child=currentProjectPath(node.child,projectId);if(child.length)return [node,...child];
 }
 return [];
}
export function createFocusReporter(send:(focus:string)=>Promise<void>,visible:()=>boolean,onError:()=>void){
 let last='',queue=Promise.resolve(),resetting=false;
 const report=(focus:string)=>{
  if(resetting||!visible()||!focus.startsWith('#/')||focus===last)return queue;
  last=focus;
  queue=queue.then(async()=>{if(resetting||!visible()){if(last===focus)last='';return}try{await send(focus)}catch{if(last===focus)last='';onError()}});
  return queue;
 };
 return Object.assign(report,{reset:async(action:()=>Promise<void>)=>{
  resetting=true;
  try{await queue;await action()}finally{last='';resetting=false}
 }});
}

export function clearRegisteredReadingPositions(storage:Pick<Storage,'getItem'|'setItem'>,nodes:GlobalNavNode[]){
 const ids=new Set<string>();
 const visit=(items:GlobalNavNode[])=>{for(const node of items){if(node.child.length)visit(node.child);else if(node.available===true&&typeof node.readingId==='string'&&/^[\w-]+$/.test(node.readingId))ids.add(node.readingId)}};
 visit(nodes);
 for(const id of ids){
  const key='docpro:'+id+':reader-v1';
  if(storage.getItem(key)===null)continue;
  try{const saved=JSON.parse(storage.getItem(key)||'{}');if(!saved||typeof saved!=='object'||Array.isArray(saved))continue;delete saved.lastDoc;delete saved.positions;delete saved.expanded;storage.setItem(key,JSON.stringify(saved))}catch{}
 }
}

const preferenceKey='docpro:project-picker-v1';
const favoriteStar='<svg class="docpro-nav-star" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2-4.6-4.4 6.3-.9Z"/></svg>';
function readPreferences(){
 const order=new Map<string,string[]>(),favorites=new Set<string>();
 try{
  const value=JSON.parse(localStorage.getItem(preferenceKey)||'{}');
  if(Array.isArray(value?.favorites))for(const path of value.favorites)if(typeof path==='string')favorites.add(path);
  if(value?.order&&typeof value.order==='object')for(const [scope,keys] of Object.entries(value.order)){
   if(Array.isArray(keys)&&keys.every(key=>typeof key==='string'))order.set(scope,keys);
  }
 }catch{}
 return {favorites,order};
}
const nodeKey=(node:GlobalNavNode)=>node.child.length?'group:'+node.id+':'+node.name:'project:'+(node.path||node.id);
export function preferredSiblings(items:GlobalNavNode[],order:string[]=[]){
 if(!order.length)return items;
 const indexed=new Map(items.map(node=>[nodeKey(node),node])),sorted:GlobalNavNode[]=[];
 for(const key of order){const node=indexed.get(key);if(node){sorted.push(node);indexed.delete(key)}}
 return [...sorted,...indexed.values()];
}
export function favoriteLeaves(nodes:GlobalNavNode[],paths:Set<string>){
 const byPath=new Map<string,GlobalNavNode>();
 function visit(items:GlobalNavNode[]){for(const node of items){if(node.child.length)visit(node.child);else if(node.path&&paths.has(node.path))byPath.set(node.path,node)}}
 visit(nodes);return [...paths].flatMap(path=>{const node=byPath.get(path);return node?[node]:[]});
}

// 鼠标悬停开菜单；触屏和键盘沿用显式激活。
export function bindHoverMenu(trigger:HTMLElement,surface:HTMLElement,isOpen:()=>boolean,open:(focus:boolean)=>void,close:()=>void){
 let hovered=false,closeTimer=0;
 const cancelClose=()=>clearTimeout(closeTimer);
 const leave=(event:PointerEvent)=>{
  const next=event.relatedTarget;
  if(!hovered||(next instanceof Node&&(trigger.contains(next)||surface.contains(next))))return;
  cancelClose();closeTimer=window.setTimeout(()=>{
   const active=document.activeElement;
   if(active!==trigger&&surface.contains(active))return;
   hovered=false;close();
  },180);
 };
 trigger.addEventListener('pointerenter',event=>{
  if(event.pointerType!=='mouse'||event.buttons)return;
  cancelClose();if(!isOpen()){hovered=true;open(false)}
 });
 trigger.addEventListener('pointerleave',leave);
 surface.addEventListener('pointerenter',cancelClose);
 surface.addEventListener('pointerleave',leave);
 trigger.addEventListener('click',event=>{
  if(event.detail!==0&&!(event instanceof PointerEvent&&event.pointerType==='touch'))return;
  cancelClose();hovered=false;if(isOpen())close();else open(event.detail===0);
 });
}

export function initGlobalNavigation(runtime:DocproRuntime,onFocusReset:()=>Promise<void>,getCurrentDocument:()=>string,reloadCurrentProject:()=>void){
 const root=document.createElement('aside');root.id='docpro-navigation';root.className='docpro-navigation';root.setAttribute('aria-label','docpro导航');
 root.innerHTML='<button class="docpro-nav-toggle" type="button" aria-label="切换项目：docpro导航" aria-expanded="false" aria-controls="docpro-nav-card"><span class="docpro-nav-current">docpro导航</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><section class="docpro-nav-card" id="docpro-nav-card" hidden><nav class="docpro-nav-list" aria-label="文档项目"></nav><div class="docpro-nav-status" role="status" hidden></div><div class="docpro-nav-tools"><button class="docpro-clear-focus" type="button" aria-label="清空焦点记录"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15.5 3.5 5 5a2 2 0 0 1 0 2.8L11.8 20H7l-3.5-3.5a2 2 0 0 1 0-2.8l9.2-10.2a2 2 0 0 1 2.8 0Z"/><path d="m7.5 9.5 8 8M7 20h14"/></svg></button></div></section>';
 // 当前项目入口跟随顶部操作组；更多菜单沿用原元素与事件，不占正文侧栏。
 document.querySelector('.topbar-actions')!.append(root);
 document.body.append(document.getElementById('reader-menu')!);document.body.classList.add('has-docpro-navigation');
 const list=root.querySelector<HTMLElement>('.docpro-nav-list')!,status=root.querySelector<HTMLElement>('.docpro-nav-status')!,toggle=root.querySelector<HTMLButtonElement>('.docpro-nav-toggle')!;
 const clearFocus=root.querySelector<HTMLButtonElement>('.docpro-clear-focus')!;
 const card=root.querySelector<HTMLElement>('.docpro-nav-card')!,currentLabel=root.querySelector<HTMLElement>('.docpro-nav-current')!;
 const favoriteList=document.createElement('nav');favoriteList.className='docpro-nav-favorites';favoriteList.hidden=true;
 favoriteList.setAttribute('aria-label','收藏项目');list.before(favoriteList);
 const favoriteAction=document.createElement('button');favoriteAction.type='button';favoriteAction.className='docpro-nav-context';favoriteAction.hidden=true;
 favoriteAction.innerHTML=favoriteStar+'<span></span>';
 root.append(favoriteAction);
 const preferences=readPreferences();
 let contextRow:HTMLElement|undefined,dragged:HTMLElement|undefined,dropRow:HTMLElement|undefined;
 const openContent=document.getElementById('open-content') as HTMLButtonElement;openContent.hidden=false;
 const openTypora=document.getElementById('open-typora') as HTMLButtonElement;openTypora.hidden=false;
 const typoraStatus=document.getElementById('typora-status')!;
 const tooltip=document.createElement('div');tooltip.className='docpro-nav-tooltip';tooltip.id='docpro-nav-tooltip';tooltip.setAttribute('role','tooltip');tooltip.hidden=true;root.append(tooltip);
 const panels:{element:HTMLElement;trigger:HTMLButtonElement}[]=[];
 let tooltipTimer:ReturnType<typeof setTimeout>|undefined,tooltipTarget:HTMLElement|undefined,loading=false;
 let nodes:GlobalNavNode[]=[],focusFailed=false;
 async function request(path:string,data?:unknown){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{const response=await fetch(runtime.apiBase+path,{method:data===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'X-Docpro-Token':runtime.token,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});if(!response.ok)throw new Error('本机服务请求失败');return response}finally{clearTimeout(timer)}
 }
 function showStatus(message:string,retry?:()=>void){
  status.replaceChildren(document.createTextNode(message));status.hidden=false;toggle.classList.toggle('has-error',Boolean(retry));
  if(retry){const button=document.createElement('button');button.type='button';button.textContent='重试';button.onclick=retry;status.append(button)}
 }
 const recordFocus=createFocusReporter(async focus=>{await request('/projects/'+encodeURIComponent(runtime.projectId)+'/focus',{focus});if(focusFailed){focusFailed=false;if(nodes.length)status.hidden=true}},()=>document.visibilityState==='visible',()=>{focusFailed=true;showStatus('阅读位置未保存',()=>{void recordFocus(location.hash)})});
 function hideTip(){clearTimeout(tooltipTimer);tooltip.hidden=true;tooltipTarget?.removeAttribute('aria-describedby');tooltipTarget=undefined}
 function tip(target:HTMLElement,desc:string){
  hideTip();if(!desc)return;
  tooltipTimer=setTimeout(()=>{if(!target.isConnected)return;tooltipTarget=target;tooltip.textContent=desc;tooltip.hidden=false;target.setAttribute('aria-describedby',tooltip.id);const rect=target.getBoundingClientRect(),size=tooltip.getBoundingClientRect(),point=clampPanel(rect,size,{width:innerWidth,height:innerHeight});tooltip.style.left=point.left+'px';tooltip.style.top=point.top+'px'},1000);
 }
 function closePanels(depth=0){
  hideTip();for(const panel of panels.splice(depth)){panel.trigger.setAttribute('aria-expanded','false');panel.element.remove()}
  if(contextRow&&!contextRow.isConnected)closeContext();
 }
 function closeNavigation(){closeContext();closePanels();root.classList.remove('is-open');card.hidden=true;toggle.setAttribute('aria-expanded','false')}
 function openNavigation(focus:boolean){
  card.hidden=false;align();root.classList.add('is-open');toggle.setAttribute('aria-expanded','true');
  document.getElementById('reader-menu')!.hidden=true;document.getElementById('more-actions')!.setAttribute('aria-expanded','false');
  if(focus)(list.querySelector<HTMLElement>('.docpro-nav-row')||status.querySelector<HTMLElement>('button'))?.focus();
 }
 function updateCurrentLabel(){
  const path=currentProjectPath(nodes,runtime.projectId),selected=path.at(-1);
  if(!selected){currentLabel.textContent='docpro导航';toggle.setAttribute('aria-label','切换项目：docpro导航');toggle.removeAttribute('title');return}
  const label=document.createElement('span');label.className='docpro-nav-label';label.textContent=selected.name;
  if(path.length>1){
   label.textContent='';label.classList.add('docpro-nav-combined');label.setAttribute('aria-hidden','true');
   const ancestor=document.createElement('small');ancestor.className='docpro-nav-ancestor';ancestor.textContent=path[0].name;
   const divider=document.createElement('span');divider.className='docpro-nav-path-divider';divider.textContent='|';
   const project=document.createElement('span');project.className='docpro-nav-project';project.textContent=selected.name;
   label.append(ancestor,divider,project);
  }
  currentLabel.replaceChildren(label);const name=path.map(item=>item.name).join(' / ');toggle.setAttribute('aria-label','切换项目：'+name);toggle.title=name;
 }
 function positionPanel(panel:HTMLElement,trigger:HTMLElement){const point=clampPanel(trigger.getBoundingClientRect(),panel.getBoundingClientRect(),{width:innerWidth,height:innerHeight});panel.style.left=point.left+'px';panel.style.top=point.top+'px'}
 function openGroup(node:GlobalNavNode,trigger:HTMLButtonElement,depth:number,scope:string){
  if(panels[depth]?.trigger===trigger)return;
  closePanels(depth);const element=document.createElement('nav');element.className='docpro-nav-flyout';element.setAttribute('aria-label',node.name);element.id='docpro-nav-submenu-'+depth;
  trigger.setAttribute('aria-controls',element.id);trigger.setAttribute('aria-expanded','true');panels.push({element,trigger});root.append(element);renderNodes(node.child,element,depth+1,scope);positionPanel(element,trigger);element.addEventListener('scroll',()=>closePanels(depth+1),{passive:true});
 }
 function savePreferences(){
  try{localStorage.setItem(preferenceKey,JSON.stringify({favorites:[...preferences.favorites],order:Object.fromEntries(preferences.order)}))}
  catch{showStatus('浏览器未能保存收藏或排序')}
 }
 function renderFavorites(){
  const favorites=favoriteLeaves(nodes,preferences.favorites);
  favoriteList.hidden=!favorites.length;favoriteList.replaceChildren();renderNodes(favorites,favoriteList,0,null);
  for(const row of root.querySelectorAll<HTMLElement>('[data-favorite-path]'))row.toggleAttribute('data-favorited',preferences.favorites.has(row.dataset.favoritePath!));
 }
 function closeContext(restore=false){
  const row=contextRow;contextRow=undefined;favoriteAction.hidden=true;favoriteAction.onclick=null;
  if(restore)(row?.isConnected?row:toggle).focus({preventScroll:true});
 }
 function showFavoriteMenu(path:string,row:HTMLElement,x:number,y:number){
  hideTip();contextRow=row;const saved=preferences.favorites.has(path);
  favoriteAction.querySelector('span')!.textContent=saved?'取消收藏':'添加收藏';
  favoriteAction.classList.toggle('is-favorite',saved);favoriteAction.hidden=false;
  const {width,height}=favoriteAction.getBoundingClientRect();
  const point=clampPanel({left:x+width,top:y},{width,height},{width:innerWidth,height:innerHeight});
  favoriteAction.style.left=point.left+'px';favoriteAction.style.top=point.top+'px';
  favoriteAction.onclick=()=>{
   if(saved)preferences.favorites.delete(path);else preferences.favorites.add(path);
   savePreferences();renderFavorites();closeContext(true);align(true);
  };
  favoriteAction.focus({preventScroll:true});
 }
 function clearDrop(){dropRow?.removeAttribute('data-drop');dropRow=undefined}
 function bindDrag(row:HTMLElement,container:HTMLElement,scope:string,depth:number){
  row.draggable=true;
  row.addEventListener('dragstart',event=>{
   if(!event.dataTransfer)return;
   closeContext();closePanels(depth);dragged=row;row.dataset.dragging='';
   event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',row.textContent||'');
  });
  row.addEventListener('dragover',event=>{
   if(!dragged||dragged===row||dragged.parentElement!==container){clearDrop();return}
   event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='move';
   if(dropRow!==row){clearDrop();dropRow=row}
   const box=row.getBoundingClientRect();row.dataset.drop=event.clientY<box.top+box.height/2?'before':'after';
  });
  row.addEventListener('dragleave',event=>{if(dropRow===row&&!(event.relatedTarget instanceof Node&&row.contains(event.relatedTarget)))clearDrop()});
  row.addEventListener('drop',event=>{
   if(dropRow!==row||!dragged||dragged.parentElement!==container)return;
   event.preventDefault();container.insertBefore(dragged,row.dataset.drop==='before'?row:row.nextElementSibling);
   preferences.order.set(scope,[...container.querySelectorAll<HTMLElement>(':scope > .docpro-nav-row')].map(item=>item.dataset.navKey!));
   savePreferences();clearDrop();
  });
  row.addEventListener('dragend',()=>{clearDrop();delete row.dataset.dragging;dragged=undefined});
 }
 function renderNodes(items:GlobalNavNode[],container:HTMLElement,depth:number,scope:string|null=''){
  for(const node of scope===null?items:preferredSiblings(items,preferences.order.get(scope))){
   const url=projectURL(node,location.href),branch=node.child.length>0;const row:HTMLElement=document.createElement(branch?'button':url?'a':'span');row.className='docpro-nav-row';
   const label=document.createElement('span');label.className='docpro-nav-label';label.textContent=node.name;row.append(label);
   if(branch&&currentProjectPath([node],runtime.projectId).length){row.classList.add('is-current','has-current-project');row.setAttribute('aria-current','location')}
   const childScope=scope+'/'+encodeURIComponent(nodeKey(node));
   if(branch){const button=row as HTMLButtonElement;button.type='button';button.setAttribute('aria-expanded','false');button.classList.add('is-group');button.onclick=()=>openGroup(node,button,depth,childScope);button.addEventListener('pointerenter',event=>{if(!dragged&&!contextRow&&event.pointerType!=='touch')openGroup(node,button,depth,childScope)})}
   else if(url){
    const link=row as HTMLAnchorElement;link.href=url;
    if(node.projectId===runtime.projectId){
     link.classList.add('is-current');link.setAttribute('aria-current','page');
     link.addEventListener('click',event=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();reloadCurrentProject()});
    }
   }
   else{row.classList.add('is-unavailable');row.setAttribute('aria-disabled','true');row.tabIndex=0}
   const desc=node.name+(node.desc?' — '+node.desc:'')+(!url&&!branch?'；项目尚未生成或不可用':'');
   row.addEventListener('pointerenter',()=>{if(dragged||contextRow)return;if(!branch)closePanels(depth);tip(row,desc)});row.addEventListener('pointerleave',()=>{if(document.activeElement!==row)hideTip()});
   row.addEventListener('focus',()=>{if(!branch)closePanels(depth);tip(row,desc)});row.addEventListener('blur',hideTip);
   const path=!branch?node.path:undefined;
   if(path){
    row.dataset.favoritePath=path;row.insertAdjacentHTML('beforeend',favoriteStar);
    row.toggleAttribute('data-favorited',preferences.favorites.has(path));
    row.addEventListener('contextmenu',event=>{event.preventDefault();showFavoriteMenu(path,row,event.clientX,event.clientY)});
   }
   row.addEventListener('keydown',event=>{
    if(path&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')){event.preventDefault();const rect=row.getBoundingClientRect();showFavoriteMenu(path,row,rect.left,rect.bottom);return}
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const siblings=[...container.querySelectorAll<HTMLElement>(':scope > .docpro-nav-row')],index=siblings.indexOf(row);siblings[(index+(event.key==='ArrowDown'?1:siblings.length-1))%siblings.length]?.focus()}
    if(branch&&event.key==='ArrowLeft'){event.preventDefault();openGroup(node,row as HTMLButtonElement,depth,childScope);panels[depth]?.element.querySelector<HTMLElement>('.docpro-nav-row')?.focus()}
    if(event.key==='ArrowRight'&&depth>0){event.preventDefault();const trigger=panels[depth-1]?.trigger;closePanels(depth-1);trigger?.focus()}
   });
   if(scope!==null){row.dataset.navKey=nodeKey(node);bindDrag(row,container,scope,depth)}
   container.append(row);
  }
 }
 async function refresh(){
  if(loading||dragged||contextRow)return;loading=true;if(!nodes.length)showStatus('正在加载导航…');
  try{const response=await request('/registry'),registry=readRegistry(await response.json());if(dragged||contextRow)return;nodes=registry.nodes;closePanels();list.replaceChildren();renderNodes(nodes,list,0);renderFavorites();updateCurrentLabel();align();status.hidden=true;toggle.classList.remove('has-error');if(focusFailed)showStatus('阅读位置未保存',()=>{void recordFocus(location.hash)});else if(!nodes.length)showStatus('暂无注册项目')}
  catch{showStatus('导航加载失败',()=>{void refresh()})}finally{loading=false}
 }
 function align(keepPanels=false){
  if(!keepPanels)closePanels();
  const rect=toggle.getBoundingClientRect();
  root.style.setProperty('--docpro-nav-top',Math.max(8,Math.min(rect.bottom+8,innerHeight-100))+'px');
  const width=card.getBoundingClientRect().width,center=(rect.left+rect.right)/2;
  root.style.setProperty('--docpro-nav-right',Math.max(8,Math.min(innerWidth-width-8,innerWidth-center-width/2))+'px');
 }
 function onEscape(event:KeyboardEvent){
  if(event.key!=='Escape')return;
  if(!root.contains(document.activeElement)){if(!card.hidden)closeNavigation();return}
  event.preventDefault();event.stopPropagation();
  if(contextRow){closeContext(true);return}
  const trigger=panels.at(-1)?.trigger;
  if(trigger){closePanels(panels.length-1);trigger.focus()}else{closeNavigation();toggle.focus()}
 }
 bindHoverMenu(toggle,root,()=>!card.hidden,openNavigation,closeNavigation);
 toggle.addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();openNavigation(true)}});
 clearFocus.addEventListener('pointerenter',()=>closePanels());clearFocus.addEventListener('focus',()=>closePanels());
 clearFocus.onclick=async()=>{
  if(clearFocus.disabled)return;clearFocus.disabled=true;clearFocus.setAttribute('aria-busy','true');hideTip();
  try{await recordFocus.reset(async()=>{
   const registry=readRegistry(await(await request('/registry')).json());
   await request('/projects/'+encodeURIComponent(runtime.projectId)+'/reset-focus',{});
   try{clearRegisteredReadingPositions(localStorage,registry.nodes)}catch{}
   focusFailed=false;status.hidden=true;toggle.classList.remove('has-error');closeNavigation();await onFocusReset();
  })}catch{showStatus('清空焦点记录失败',()=>clearFocus.click())}
  finally{clearFocus.disabled=false;clearFocus.removeAttribute('aria-busy')}
 };
 openContent.onclick=async()=>{
  document.getElementById('reader-menu')!.hidden=true;document.getElementById('more-actions')!.setAttribute('aria-expanded','false');openContent.disabled=true;
  try{await request('/projects/'+encodeURIComponent(runtime.projectId)+'/open-content',{});showStatus('已打开源码 content 目录');setTimeout(()=>{if(!focusFailed&&status.textContent==='已打开源码 content 目录')status.hidden=true},3000)}
  catch{showStatus('打开目录失败',()=>openContent.click())}finally{openContent.disabled=false}
 };
 openTypora.onclick=async()=>{
  if(openTypora.disabled)return;
  openTypora.disabled=true;openTypora.setAttribute('aria-busy','true');typoraStatus.hidden=true;
  try{
   await request('/projects/'+encodeURIComponent(runtime.projectId)+'/open-typora',{document:getCurrentDocument()});
   document.getElementById('reader-menu')!.hidden=true;document.getElementById('more-actions')!.setAttribute('aria-expanded','false');
  }catch{
   typoraStatus.textContent='未能打开 Typora，请确认已安装且当前源文档仍存在。';typoraStatus.hidden=false;
  }finally{openTypora.disabled=false;openTypora.removeAttribute('aria-busy')}
 };
 document.addEventListener('pointerdown',event=>{if(!root.contains(event.target as Node))closeNavigation();else if(contextRow&&!favoriteAction.contains(event.target as Node))closeContext()});
 document.addEventListener('keydown',onEscape,true);
 document.addEventListener('focusin',event=>{if(!root.contains(event.target as Node))closeNavigation()});
 window.addEventListener('resize',()=>{closeNavigation();align()});
 window.addEventListener('focus',()=>{if(document.visibilityState==='visible')void refresh()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refresh();else closeNavigation()});
 new MutationObserver(()=>{if(document.body.classList.contains('nav-open')||document.body.classList.contains('outline-open'))closeNavigation();align()}).observe(document.body,{attributes:true,attributeFilter:['class']});
 list.addEventListener('scroll',()=>closePanels(),{passive:true});
 align();void refresh();return {recordFocus,align,close:closeNavigation};
}
