import {bindArticleFontSize} from './article-font-size';
import {bookmarkRoute,initialOffset,historyOffset} from './bookmark';
import './style.css';
import {applyEdit,changeFilteredBranches,initial,makeEdit,marked,markOf,matches,names,nextFilter,treeScrollPosition,visibleTree,type Edit,type Filter,type Label,type Labels} from './document-labels';
import {labelStore} from './label-store';
import {labelHistory} from './label-history';
import type {Page,Payload} from './types';
import {renderMarkdown,escape} from './render';
import {buildDocumentTree,type NavNode} from './document-tree';
import {renderDocumentTree} from './document-tree-view';
import {routeURL} from './html';
import {headingRole} from './document-structure';
import {prefixedTitle,headingPrefixes,stripTitlePrefix} from './numbering';
import {createTextSearchIndex,searchDocuments,searchSnippet,highlightMatches,type SearchEntry} from './search';
import {bindBackToTop} from './back-to-top';
import {bindPaneResizers,isSidebarDrawer} from './pane-resize';
import {bindScrollIndicator} from './scroll-indicator';
import {applyTreeBulkAction,treeBulkAction} from './navigation';
import {createAssetLoader,portableName} from './assets';
import type {ResourceResult} from './deferred-resource';
import {createPageStore} from './page-content';
import {createPrefetcher,directPageIds} from './prefetch';
import {bindHoverMenu,initGlobalNavigation,localRuntime} from './global-navigation';

// 阅读器消费已登记的正文与配置；正式服务读取原件，技能预览兼容静态内容包。
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const article=$('article'),scroller=$('document-scroll'),app=$('app'),loading=$('loading');
const updateBackToTop=bindBackToTop($<HTMLButtonElement>('back-to-top'),scroller,article);
const search=$<HTMLInputElement>('search-input');
const workspace=document.querySelector<HTMLElement>('.workspace')!,topbar=document.querySelector<HTMLElement>('.topbar')!;
const initialConfig=window.DOCPRO_CONTENT?.config;
const runtime=localRuntime(window.DOCPRO_RUNTIME,location.href);
const defaultCover=new URL('./covers/water-reflection.png',import.meta.url).href;
const documentLogo=new URL('./docpro-document.svg',import.meta.url).href;
let globalNavigation:ReturnType<typeof initGlobalNavigation>|undefined;
const home=initialConfig?.home||'content/首页.md',storageKey=`docpro:${initialConfig?.project.id||location.pathname}:reader-v1`;
interface SavedState {lastDoc?:string;positions?:Record<string,number>;sidebarCollapsed?:boolean;outlineCollapsed?:boolean}
let saved:SavedState={};
try{saved=JSON.parse(localStorage.getItem(storageKey)||'{}')||{}}catch{}
let outlineCollapsed=Boolean(saved.outlineCollapsed);
const positions:Record<string,number>=saved.positions&&typeof saved.positions==='object'?saved.positions:{};
const expanded=new Set<string>();
const folderLinkPrefix='#docpro-folder=';
let docs=new Map<string,Page>(),navNodes=new Map<string,NavNode>(),pageNodes=new Map<string,NavNode>();
let downloadURL:string|undefined;
let roots:NavNode[]=[],payload:Payload|undefined,current:Page|undefined,activeDoc:string|undefined,mountedDoc:string|undefined;
let searchIndex:SearchEntry[]|undefined,searchController:AbortController|undefined;
let assetURL:ReturnType<typeof createAssetLoader>,projectMark:string|undefined;
let pageStore:ReturnType<typeof createPageStore>,prefetch:ReturnType<typeof createPrefetcher>|undefined;
let hoverTimer:ReturnType<typeof setTimeout>|undefined;
let headings:HTMLElement[]=[],outlineLinks:HTMLAnchorElement[]=[],cleanup=()=>{},generation=0,restoring=false;
let explicitHeading:HTMLElement|undefined,headingFeedback:Animation|undefined;
let scrollTimer:number|undefined;
const mobile=()=>isSidebarDrawer(innerWidth);
const compactOutline=()=>matchMedia('(max-width: 1000px)').matches;
function readRoute(){return bookmarkRoute(location.hash,home,docs,payload?.aliases)}
const labelButton=$<HTMLButtonElement>('label-filter'),labelGroup=$('document-labels');
let labels=initial(),ids:string[]=[],selected=new Set<string>(),shown:NavNode[]=[];
let store:ReturnType<typeof labelStore>,labelQueue=Promise.resolve(),writeNumber=0,ready=false;
const trail=labelHistory(storageKey+':history:',history.state?.cursor);
let toastTimer=0;
function notice(message:string){
 const toast=$('toast');toast.textContent=message;toast.hidden=false;
 clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>toast.hidden=true,4500);
}
function reconcile(next:Labels){
 const same=labels.filter.rev===next.filter.rev&&Object.keys(labels.marks).length===Object.keys(next.marks).length
  &&Object.keys(labels.marks).every(id=>labels.marks[id].rev===next.marks[id]?.rev);
 labels=next;
 if(ready&&!same){closeMenu();renderNav()}
}
function refreshLabels(onCurrent?:()=>void){
 const observed=writeNumber;
 labelQueue=labelQueue.then(async()=>{
  if(observed!==writeNumber)return;
  const state=await store();
  if(observed===writeNumber){reconcile(state);onCurrent?.()}
 }).catch(()=>notice('无法读取标记，请刷新重试'));
 return labelQueue;
}
function applyLabelChange(edit:Edit){
 const updated=applyEdit(labels,edit);
 if(!updated){notice('标记或筛选已更新，保留较新的记录');void refreshLabels();return false}
 labels=updated;
 const number=++writeNumber;
 labelQueue=labelQueue.then(async()=>{
  const saved=await store(edit);
  if(number!==writeNumber)return;
  reconcile(saved);
 }).catch(async()=>{
  notice('标记或筛选未保存，正在核对最新记录');
  try{const latest=await store();if(number===writeNumber){labels=latest;renderNav()}}catch{notice('保存失败，请重新打开本机阅读器')}
 });
 return true;
}
function syncLabels(){
 const filter=labels.filter.name;
 selected=new Set(ids.filter(id=>matches(markOf(labels,id),filter)));
 const current=filter!=='all'&&!selected.size?'all':filter;
 shown=current==='all'?roots:visibleTree(roots,docs,pageNodes,selected);
 const next=nextFilter(ids,labels);
 labelButton.disabled=next===current;
 labelButton.hidden=false;labelButton.querySelector('span')!.textContent=names[current];
 labelButton.toggleAttribute('data-active',current!=='all');
 labelButton.title='筛选文档，当前'+names[current]+'，点击切换到'+names[next];
 labelButton.setAttribute('aria-label',labelButton.title);
 labelGroup.hidden=!activeDoc||!ids.includes(activeDoc);
 const mark=markOf(labels,activeDoc||'');
 resetLabels.disabled=labelGroup.hidden||!marked(mark);
 for(const button of labelGroup.querySelectorAll<HTMLButtonElement>('[data-label]')){
  button.setAttribute('aria-pressed',String(matches(mark,button.dataset.label as Label)));
 }
 const count=current==='all'?ids.length:selected.size;
 $('doc-count').textContent=count+(payload?.config.mode==='documents'?' 篇文档':' 篇项目文档');
 $('wiki-nav').setAttribute('aria-label',names[current]+'项目文档');
}
interface TreePosition {expanded:string[];top:number}
const treeScroll=treeScrollPosition();
let pendingNav:number|undefined,pendingOutline:number|undefined;
const treePosition=():TreePosition=>({expanded:[...expanded],top:treeScroll.read($('wiki-nav').scrollTop)});
function restoreTree(tree:TreePosition){
 expanded.clear();
 for(const id of tree.expanded)if(navNodes.has(id))expanded.add(id);
 pendingNav=tree.top;
}
function restoreOffsets(){
 if(pendingNav!==undefined&&!$('wiki-nav').hasAttribute('aria-busy')){
  treeScroll.restore($('wiki-nav'),pendingNav);pendingNav=undefined;
 }
 if(pendingOutline!==undefined&&!restoring){
  $('outline-nav').scrollTop=pendingOutline;pendingOutline=undefined;
 }
}
function view(){
 return {doc:activeDoc,scroll:scroller.scrollTop,selectedAnchor:explicitHeading?readRoute().anchor:undefined,
  tree:treePosition(),query:search.value,outlineTop:$('outline-nav').scrollTop,
  sidebarCollapsed:document.body.classList.contains('sidebar-collapsed'),outlineCollapsed,
  drawer:document.body.classList.contains('nav-open')?'sidebar':document.body.classList.contains('outline-open')?'outline':'',
  font:articleFont.size,cursor:trail.current};
}
type View=ReturnType<typeof view>;
function rememberView(){
 if(!ready||restoring||!activeDoc)return;
 history.replaceState(view(),'',location.href);
}
function step(action:()=>void,edit?:Edit){
 if(!ready||restoring)return;
 const before=view();
 if(edit){
  if(!applyLabelChange(edit))return;
  trail.advance(edit);
  // Filtering changes the visible rows only. Do not replace the user's expansion choices.
  pendingNav=before.tree.top;
 }
 action();restoreOffsets();
 const after=view();
 if(JSON.stringify(before)===JSON.stringify(after))return;
 history.replaceState(before,'',location.href);
 history.pushState(after,'',location.href);
}
function selectLabel(choice:{doc:string;label:Label}|{filter:Filter}){
 const edit=makeEdit(labels,ids,choice);if(!edit)return;
 step(renderNav,edit);
}
labelGroup.onclick=event=>{
 const label=(event.target as Element).closest<HTMLButtonElement>('[data-label]')?.dataset.label as Label|undefined;
 if(activeDoc&&label)selectLabel({doc:activeDoc,label});
};
labelButton.onclick=()=>selectLabel({filter:nextFilter(ids,labels)});
function persist(){
 if(!payload||document.visibilityState==='hidden')return;
 try{
  const previous=JSON.parse(localStorage.getItem(storageKey)||'{}')||{};
  const state={...previous,lastDoc:activeDoc,sidebarCollapsed:document.body.classList.contains('sidebar-collapsed'),outlineCollapsed};
  if(activeDoc&&Object.hasOwn(positions,activeDoc))state.positions={...previous.positions,[activeDoc]:positions[activeDoc]};
  localStorage.setItem(storageKey,JSON.stringify(state));
 }catch{}
}
function savePosition(){
 if(!activeDoc||restoring||!payload)return;
 restoreOffsets();positions[activeDoc]=scroller.scrollTop;rememberView();persist();
}
function resourceIdentity(href:string,page=current):{id:string;anchor:string}|undefined{
 if(!payload||/^(?:https?:|mailto:|data:|blob:)/i.test(href))return undefined;
 try{
  const value=href.replace(/\\/g,'/').replace(/^file:\/\//,'');
  const url=new URL(value,value.startsWith('/')?'https://local/':`https://local/${(page?.id||home).split('/').map(encodeURIComponent).join('/')}`);
  let id=decodeURIComponent(url.pathname).replace(/^\//,'');
  id=payload.aliases?.[id]||id;
  id=id.replace(/:(\d+)(?:-\d+)?$/,'');
  id=payload.aliases?.[id]||id;
  return {id,anchor:decodeURIComponent(url.hash.slice(1))};
 }catch{return undefined}
}
function resource(href:string,page=current):ResourceResult{
 if(!payload)return undefined;
 if(/^(https?:|mailto:|data:|blob:)/i.test(href))return href;
 if(href.startsWith(folderLinkPrefix))return href;
 const target=resourceIdentity(href,page);if(!target)return undefined;
 const doc=payload.pages.find(p=>p.id===target.id||p.id===target.id.replace(/\/$/,'')+'/index.md');
 if(doc)return routeURL(doc.id,target.anchor);
 const asset=payload.assets[target.id];
 if(asset){const load=assetURL;
  if(target.anchor==='docpro-save'&&/\.txt$/i.test(target.id)&&!payload.live){
   if(asset.saveData===undefined)return undefined;
   return ()=>load(target.id,true);
  }
  return ()=>load(target.id).then(url=>{if(!url)return undefined;const resolved=new URL(url);resolved.hash=target.anchor;return resolved.href})}
 // 未收入内容包的本地链接没有可访问的目标，避免落回维护机器路径。
 return undefined;
}
function resolveResource(value:ResourceResult):Promise<string|undefined>{return typeof value==='function'?value():Promise.resolve(value)}
function downloadName(href:string,page:Page):string|undefined{
 const target=resourceIdentity(href,page);if(!target||!payload)return undefined;
 const asset=payload.assets[target.id];
 if(asset?.saveData!==undefined&&target.anchor==='docpro-save')return portableName(payload.config.project.title,target.id);
 if(asset?.saveData!==undefined)return undefined;
 return asset&&!/^(?:image\/|video\/|audio\/|application\/pdf(?:;|$))/i.test(asset.mime)?target.id.split('/').pop():undefined;
}
function prefetchPages(nodes:readonly NavNode[]){
 return directPageIds(nodes).flatMap(id=>{const page=docs.get(id);return page?.body?[{id,bytes:page.body.bytes}]:[]});
}
function prefetchChildren(id:string){
 const node=roots.find(root=>root.pageId===id)||pageNodes.get(id);
 prefetch?.plan(prefetchPages(id===home?roots:node?.children||[]));
}
function renderNav(){
 syncLabels();
 if(renderSearch()){syncNav();restoreOffsets();return}
 $('search-status').hidden=true;
 $('wiki-nav').innerHTML=renderDocumentTree(shown,expanded,projectMark,payload?.icons);syncNav();restoreOffsets();
}
function syncCollapseTree(){
 const button=$<HTMLButtonElement>('collapse-tree'), action=search.value.trim()?undefined:treeBulkAction(shown,expanded);
 button.disabled=!action;
 button.title=action==='collapse'?'收起全部':'展开全部';button.setAttribute('aria-label',button.title);
 button.querySelector('use')!.setAttribute('href',action==='collapse'?'#i-collapse-tree':'#i-expand-tree');
}
function syncNav(){
 syncCollapseTree();
 const locate=$<HTMLButtonElement>('locate-document');locate.disabled=!activeDoc||!pageNodes.has(activeDoc);locate.title=locate.disabled?'首页无需定位':'定位当前文档';
 for(const link of document.querySelectorAll<HTMLAnchorElement>('.doc-link,.search-result')){
  const selected=Boolean(activeDoc)&&link.dataset.doc===activeDoc;link.classList.toggle('active',selected);if(link.classList.contains('doc-link'))link.parentElement!.classList.toggle('active',selected);
  if(selected)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
 }
}
function locateCurrentDocument(){
 const node=activeDoc?pageNodes.get(activeDoc):undefined;if(!node)return;
 // 只展开当前路径；不触发文档导航、正文重渲染或阅读位置变化。
 let parent=node.parent;while(parent){expanded.add(parent.id);parent=parent.parent}
 search.value='';renderNav();persist();
 const nav=$('wiki-nav'),link=nav.querySelector<HTMLAnchorElement>('.doc-link[aria-current="page"]');if(!link)return;
 link.focus({preventScroll:true});
 const item=link.getBoundingClientRect(),viewport=nav.getBoundingClientRect();
 if(item.top<viewport.top+4||item.bottom>viewport.bottom-4)nav.scrollTop+=(item.top+item.bottom-viewport.top-viewport.bottom)/2;
}
type DirectoryPane='sidebar'|'outline';
let previewCloseTimer=0;
function clearDirectoryPreview(){
 clearTimeout(previewCloseTimer);delete app.dataset.directoryPreview;
}
function bindDirectoryPreview(name:DirectoryPane,trigger:HTMLElement,directory:HTMLElement,compact:()=>boolean){
 trigger.addEventListener('pointerenter',event=>{
  if(event.pointerType!=='mouse'||event.buttons||compact()||trigger.hidden||trigger.hasAttribute('data-await-pointer-leave')||!document.body.classList.contains(name+'-collapsed'))return;
  clearTimeout(previewCloseTimer);app.dataset.directoryPreview=name;syncPanels();
 });
 const leave=(event:PointerEvent)=>{
  const next=event.relatedTarget;
  if(app.dataset.directoryPreview!==name||(next instanceof Node&&(trigger.contains(next)||directory.contains(next))))return;
  clearTimeout(previewCloseTimer);
  previewCloseTimer=window.setTimeout(()=>{
   if(app.dataset.directoryPreview!==name)return;
   const restoreFocus=directory.contains(document.activeElement);
   clearDirectoryPreview();syncPanels();
   if(restoreFocus)trigger.focus({preventScroll:true});
  },120);
 };
 trigger.addEventListener('pointerleave',event=>{trigger.removeAttribute('data-await-pointer-leave');leave(event)});
 directory.addEventListener('pointerleave',leave);
 directory.addEventListener('pointerenter',()=>{if(app.dataset.directoryPreview===name)clearTimeout(previewCloseTimer)});
}
function closeMobile(){
 clearDirectoryPreview();
 document.body.classList.remove('nav-open','outline-open');workspace.inert=false;topbar.inert=false;$('sidebar').inert=false;scroller.inert=false;
 $('mobile-backdrop').hidden=true;syncPanels();
}
function syncPanels(){
 const preview=app.dataset.directoryPreview;
 const navOpen=document.body.classList.contains('nav-open')||(!mobile()&&(preview==='sidebar'||!document.body.classList.contains('sidebar-collapsed')));
 const tocOpen=document.body.classList.contains('outline-open')||(!compactOutline()&&activeDoc!==home&&(preview==='outline'||!document.body.classList.contains('outline-collapsed')));
 for(const id of ['show-sidebar','collapse-sidebar'])$(id).setAttribute('aria-expanded',String(navOpen));
 for(const id of ['show-outline','hide-outline','mobile-toc'])$(id).setAttribute('aria-expanded',String(tocOpen));
}
function setPanel(name:DirectoryPane,collapsed:boolean){
 clearDirectoryPreview();
 if(name==='outline')outlineCollapsed=collapsed;
 document.body.classList.toggle(name+'-collapsed',collapsed);
 syncPanels();persist();
}
function prepareHeadings(doc:Page){
 const used=new Map<string,number>();
 const selector=payload?.config.mode==='documents'?'h1:not(.document-title),h2,h3,h4,h5,h6':'h2,h3,h4,h5,h6';
 article.querySelectorAll<HTMLElement>(selector).forEach((heading,index)=>{
  const slug=(heading.textContent||'').trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s+/g,'-')||'section-'+index;
  const count=used.get(slug)||0;used.set(slug,count+1);heading.id ||= slug+(count?'-'+count:'');
 });
 if(payload?.config.mode==='documents')return;
 const bodyHeadings=[...article.querySelectorAll<HTMLElement>('h2,h3,h4,h5,h6')];
 // HTML与Markdown标题都以最终DOM为准，避免两类标题混排时展示规则错位。
 const prefixes=headingPrefixes(bodyHeadings.map(heading=>{
  const title=heading.textContent||'';
  return {level:Number(heading.tagName.slice(1)),title,rule:doc.sourceOnly||doc.id===home?{identity:true}:headingRole(title)};
 }));
 bodyHeadings.forEach((heading,index)=>{
  // 先保存原始锚点，再插入编号；只移除旧编号文本，不拆散行内链接、代码与强调。
  heading.id ||= 'body-heading-'+index;
  const prefix=prefixes[index];if(!prefix)return;
  const original=heading.textContent||'',stripped=stripTitlePrefix(original),title=stripped.trim();let remove=original.length-stripped.length;
  const walker=document.createTreeWalker(heading,NodeFilter.SHOW_TEXT);
  while(remove>0){const text=walker.nextNode();if(!text)break;const count=Math.min(remove,text.textContent?.length||0);text.textContent=(text.textContent||'').slice(count);remove-=count}
  const display=prefixedTitle(original,prefix,true);heading.prepend(document.createTextNode(display.slice(0,display.length-title.length)));
 });
}
function buildOutline(doc:Page){
 headings=[...article.querySelectorAll<HTMLElement>('.document-title,h1[id]:not(.document-title),h2[id],h3[id],h4[id],h5[id],h6[id]')];
 const raw=payload?.config.mode==='documents'&&!doc.generated;
 const levels=(raw?headings:headings.slice(1)).map(h=>Number(h.tagName.slice(1))),minimum=levels.length?Math.min(...levels):2;
 $('outline-nav').innerHTML=headings.map((heading,index)=>{
  const body=raw||index>0,anchor=body?heading.id:'',level=body?Math.max(1,Number(heading.tagName.slice(1))-minimum+1):0,title=body?heading.textContent||'':doc.title;
  return `<a class="outline-link${body?'':' outline-title'}" data-level="${level}" data-anchor="${escape(anchor)}" href="${routeURL(doc.id,anchor)}" title="${escape(title)}"><span>${escape(title)}</span></a>`;
 }).join('');
 outlineLinks=[...$('outline-nav').querySelectorAll<HTMLAnchorElement>('a')];markOutline();
}
function markOutline(){
 if(current?.id===home){const cover=$('cover-banner'),height=cover.offsetHeight+cover.offsetTop,offset=Math.min(scroller.scrollTop,height+32);cover.style.transform=`translateY(-${offset}px)`;$('outline').style.paddingTop=`${Math.max(43,height+39-offset)}px`}
 if(!headings.length)return;
 const top=scroller.getBoundingClientRect().top+96;let index=explicitHeading?headings.indexOf(explicitHeading):-1;
 // 短文末尾无法把标题顶到上沿：明确选择优先，直到读者再次手动滚动。
 if(index<0){index=0;for(let i=1;i<headings.length;i++){if(!headings[i].getClientRects().length)continue;if(headings[i].getBoundingClientRect().top<=top)index=i;else break}}
 outlineLinks.forEach((link,i)=>{link.classList.toggle('active',i===index);if(i===index)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current')});
}
function releaseHeading(){if(scroller.scrollHeight<=scroller.clientHeight)return;explicitHeading=undefined;markOutline()}
function recenterOutline(event:MouseEvent){
 const target=event.target,outline=$('outline-nav');
 if(event.defaultPrevented||!outline.clientHeight||!(target instanceof Element))return;
 const interactive=target.closest('a,button,input,select,textarea,label,summary,audio,video,img,[contenteditable],[tabindex],.diagram-frame');
 if(interactive&&interactive!==article&&interactive!==scroller)return;
 const link=outline.querySelector('[aria-current="location"]');if(!link)return;
 const row=link.getBoundingClientRect(),top=outline.getBoundingClientRect().top+outline.clientTop,height=outline.clientHeight;
 outline.dispatchEvent(new Event('docpro:navigate'));
 if(row.top>=top&&row.bottom<=top+height)return;
 outline.scrollTo({top:outline.scrollTop+(row.top+row.bottom)/2-top-height/2,behavior:'instant'});
}
function revealHeading(target:HTMLElement){
 headingFeedback?.cancel();
 const style=getComputedStyle(target),ink=style.color;
 const feedback=style.getPropertyValue('--reader-heading-feedback').trim(),reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const glow=style.getPropertyValue('--reader-heading-glow').trim();
 headingFeedback=target.animate([
  {color:ink,textShadow:'0 0 0 transparent'},
  {color:feedback,textShadow:reduced?'none':`0 1px 14px ${glow}`,offset:.32},
  {color:ink,textShadow:'0 0 0 transparent'},
 ],{duration:reduced?320:1100,easing:'cubic-bezier(.22,.61,.36,1)'});
}
function clearDownload(){if(downloadURL)URL.revokeObjectURL(downloadURL);downloadURL=undefined;$('download-markdown').removeAttribute('href')}
function setDownload(doc:Page,markdown:string){
 clearDownload();downloadURL=URL.createObjectURL(new Blob([markdown],{type:'text/markdown;charset=utf-8'}));
 const link=$<HTMLAnchorElement>('download-markdown');link.href=downloadURL;link.download=doc.title.replace(/[\\/:*?"<>|]/g,'_')+'.md';
}
async function mount(id:string,anchor='',position?:number,preserveTree=false){
 const doc=docs.get(id);if(!doc||!payload)return;
 restoring=true;explicitHeading=undefined;headingFeedback?.cancel();
 for(const pane of [scroller,$('outline-nav'),wikiNav])pane.dispatchEvent(new Event('docpro:navigate'));
 const operation=++generation;prefetch?.reset();clearTimeout(hoverTimer);
 if(activeDoc!==id||mountedDoc!==id){
  activeDoc=id;current=doc;mountedDoc=undefined;cleanup();cleanup=()=>{};clearDownload();headings=[];outlineLinks=[];$('outline-nav').replaceChildren();delete article.dataset.page;
  if(!preserveTree){let parent=pageNodes.get(id)?.parent;while(parent){expanded.add(parent.id);parent=parent.parent}}
  renderNav();
  $('topbar-title').innerHTML=`<span>${escape(doc.title)}</span>`;
  const date=doc.updated?`${doc.updated.slice(0,4)}年${Number(doc.updated.slice(5,7))}月${Number(doc.updated.slice(8,10))}日`:'';
  $('topbar-subtitle').textContent=id===home?'':doc.sourceOnly?'来源资料 · '+id.replace('sources/',''):date?'修改于'+date:'';
  document.body.classList.toggle('outline-collapsed',id===home||outlineCollapsed);$('show-outline').hidden=id===home;$('mobile-toc').hidden=id===home;
  syncPanels();
  document.querySelector('.reading-pane')!.classList.toggle('has-cover',id===home);$('cover-banner').hidden=id!==home;$('outline').style.paddingTop='';
  $('cover-image').removeAttribute('src');$('cover-image').hidden=true;
  delete $('cover-image').dataset.defaultCover;
  if(id===home){$<HTMLImageElement>('cover-image').src=defaultCover;$('cover-image').dataset.defaultCover='';$('cover-image').hidden=false}
  if(id===home&&payload.config.project.cover)void resolveResource(resource('/'+payload.config.project.cover,doc)).then(cover=>{if(cover&&operation===generation){$<HTMLImageElement>('cover-image').src=cover;delete $('cover-image').dataset.defaultCover;$('cover-image').hidden=false}}).catch(()=>{});
  $('cover-banner').style.transform='';document.title=doc.title===payload.config.project.title?doc.title:doc.title+' · '+payload.config.project.title;
  const rawDocument=payload.config.mode==='documents'&&!doc.generated;
  article.innerHTML=rawDocument?'':`<h1 class="document-title"><span>${escape(doc.title)}</span></h1>${date?`<div class="document-meta">${escape(date)}修改</div>`:''}`;
  const body=document.createElement('div');article.append(body);
  if(!pageStore.has(id)){body.textContent='正在加载文档…';body.setAttribute('role','status')}
  let markdown:string;
  try{markdown=await pageStore.load(id)}catch{
   if(operation!==generation)return;
   body.removeAttribute('role');body.textContent='文档加载失败，请重试。';const retry=document.createElement('button');retry.type='button';retry.textContent='重试';retry.onclick=()=>{void mount(id,anchor,position)};body.append(retry);restoring=false;return;
  }
  if(operation!==generation)return;body.removeAttribute('role');setDownload(doc,markdown);
  const dispose=await renderMarkdown(body,rawDocument?markdown:markdown.replace(/^#\s+[^\n]+\n/,''),href=>resource(href,doc),href=>downloadName(href,doc));
  if(operation!==generation){dispose();return}cleanup=dispose;mountedDoc=id;
  if(id===home)body.querySelector('ol')?.classList.add('home-entry-list');
  // 仅为访问过的链接着色。手动“已阅”不读取访问记录。
  for(const link of body.querySelectorAll<HTMLAnchorElement>('a[href^="#/"]')){
   const [target,section]=link.getAttribute('href')!.slice(2).split('/');
   try{if(!section&&Object.hasOwn(positions,decodeURIComponent(target)))link.classList.add('reader-link-read')}catch{}
  }
  article.querySelectorAll<HTMLImageElement>('img').forEach(img=>{img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label',(img.alt||'图片')+'，点击放大')});
  prepareHeadings(doc);article.dataset.page=id;buildOutline(doc);
 }
 if(operation!==generation)return;
 const target=anchor?article.querySelector<HTMLElement>('[id="'+CSS.escape(anchor)+'"]'):null;
 // 历史滚动位置可能代替anchor传入；仍核验当前URL，避免登记已经删除的章节。
 const focusAnchor=globalNavigation?readRoute().anchor:'';
 if(focusAnchor&&!article.querySelector<HTMLElement>('[id="'+CSS.escape(focusAnchor)+'"]'))history.replaceState(history.state,'',routeURL(id));
 const savedAnchor=preserveTree?history.state?.selectedAnchor:focusAnchor;
 const selected=target||(savedAnchor?article.querySelector<HTMLElement>('[id="'+CSS.escape(savedAnchor)+'"]'):null);
 if(selected){
  let parent=selected.parentElement;
  while(parent&&parent!==article){if(parent instanceof HTMLDetailsElement)parent.open=true;parent=parent.parentElement}
 }
 if(target)scroller.scrollTop+=target.getBoundingClientRect().top-scroller.getBoundingClientRect().top-32;
 else scroller.scrollTop=position??(anchor?0:positions[id]||0);
 explicitHeading=headings.find(heading=>heading===selected||Boolean(selected&&heading.contains(selected)));
 if(target&&explicitHeading)revealHeading(explicitHeading);
 requestAnimationFrame(()=>{if(operation!==generation)return;restoring=false;markOutline();updateBackToTop();savePosition();prefetchChildren(id);globalNavigation?.align();void globalNavigation?.recordFocus(location.hash)});syncNav();
}
function navigate(id:string,anchor='',options:{scroll?:number;clearSearch?:boolean}={}){
 if(!docs.has(id))return;
 savePosition();const url=routeURL(id,anchor),before=view();
 if(options.clearSearch){search.value='';renderNav()}
 const routeChanged=location.hash!==url;
 const moved=options.scroll!==undefined&&options.scroll!==before.scroll;
 const jump=anchor&&before.selectedAnchor!==anchor;
 closeMobile();closeMenu();
 if(routeChanged||moved||jump||before.query!==search.value||before.drawer){
  history.pushState({...view(),doc:id,scroll:options.scroll,selectedAnchor:anchor||undefined},'',url);
 }
 void mount(id,anchor,options.scroll);article.focus({preventScroll:true});
}
function restoreView(state:View){
 restoreTree(state.tree);
 pendingOutline=state.outlineTop;search.value=state.query;
 outlineCollapsed=state.outlineCollapsed;
 document.body.classList.toggle('sidebar-collapsed',state.sidebarCollapsed);
 document.body.classList.toggle('outline-collapsed',state.doc===home||outlineCollapsed);
 closeMobile();
 if(state.drawer==='sidebar'&&mobile())openNavDrawer();
 else if(state.drawer==='outline'&&compactOutline())openOutlineDrawer();
 renderNav();restoreOffsets();
}
function routeFromHistory(){
 if(!payload||!ready)return;
 closeMenu();clearTimeout(scrollTimer);restoring=true;
 const {id,anchor}=readRoute(),state=history.state as View|null;
 const managed=state?.doc===id&&state.tree;
 if(managed){
  articleFont.restore(state.font);
  for(const edit of trail.traverse(state.cursor))applyLabelChange(edit);
  restoreView(state);
 }else closeMobile();
 const position=managed?state.scroll:historyOffset(id,anchor,state||undefined);
 void mount(id,position==null?anchor:'',position,Boolean(managed));
}
function closeMenu(){
 resetLabels.onclick=null;moreMenu.hidden=true;moreButton.setAttribute('aria-expanded','false');
}
function showSearch(){
 if(!payload||document.querySelector('dialog[open]'))return;
 closeMenu();if(mobile())openNavDrawer();else setPanel('sidebar',false);search.focus();search.select();
}
function buildSearchIndex(){
 const controller=new AbortController();searchController=controller;
 void pageStore.loadSearch().then(texts=>{
  if(searchController!==controller||controller.signal.aborted)return;
  const contents=new Map(texts.map(entry=>[entry.id,entry.text]));
  const entries=[...docs.values()].map(page=>{
  const path:string[]=[];let node=pageNodes.get(page.id)?.parent;
  while(node){path.unshift(node.title);node=node.parent}
  return {id:page.id,title:page.title,text:contents.get(page.id)||'',breadcrumb:page.sourceOnly?'来源资料':path.join(' / ')};
  });
  const pdfEntries=texts.filter(entry=>entry.assetId).map(entry=>({id:entry.id,title:entry.title!,text:entry.text,breadcrumb:`PDF · 第 ${entry.page} 页`,assetId:entry.assetId,page:entry.page}));
  const index=createTextSearchIndex([...entries,...pdfEntries]);
  searchIndex=index;searchController=undefined;renderNav();
 }).catch(()=>{
  if(searchController!==controller||controller.signal.aborted)return;
  searchController=undefined;$('wiki-nav').removeAttribute('aria-busy');
  $('search-status').textContent='搜索准备失败，请重新输入关键词重试';
 });
}
function renderSearch():boolean{
 if(!payload||!search.value.trim()){
  searchController?.abort();searchController=undefined;$('wiki-nav').removeAttribute('aria-busy');return false;
 }
 if(!searchIndex){
  $('search-status').hidden=false;$('search-status').textContent='正在准备全文搜索…';
  $('wiki-nav').replaceChildren();$('wiki-nav').setAttribute('aria-busy','true');
  if(!searchController)buildSearchIndex();return true;
 }
 $('wiki-nav').removeAttribute('aria-busy');
 const filtered=labels.filter.name!=='all'&&selected.size;
 const index=filtered?searchIndex.filter(entry=>{
  if(!entry.assetId)return selected.has(entry.id);
  const attachment=navNodes.get(entry.assetId)?.pageId;
  return !!attachment&&selected.has(attachment);
 }):searchIndex;
 const {terms,total,matches}=searchDocuments(index,search.value);
 $('search-status').hidden=false;
 $('search-status').textContent=total?`找到 ${total} 条结果${total>60?'，显示前 60 条':''}`:'没有匹配文档，可尝试更短的关键词';
 $('wiki-nav').innerHTML=matches.map(page=>{
  const asset=page.assetId?payload!.assets[page.assetId]:undefined;
  const href=asset?.url?new URL(asset.url,document.baseURI).href+'#page='+page.page:routeURL(page.id);
  return `<a class="search-result" href="${escape(href)}" ${page.assetId?'target="_blank" rel="noopener noreferrer"':`data-doc="${escape(page.id)}"`}><span class="search-result-title">${highlightMatches(page.title,terms)}</span>${page.breadcrumb?`<span class="search-result-path">${escape(page.breadcrumb)}</span>`:''}<span class="search-result-snippet">${highlightMatches(searchSnippet(page.text,terms),terms)}</span></a>`;
 }).join('');
 return true;
}
function showImage(img:HTMLImageElement){
 if(!img.getAttribute('src')||img.dataset.assetState)return;
 const viewer=$<HTMLImageElement>('viewer-image');viewer.src=img.src;viewer.alt=img.alt;$('viewer-caption').textContent=img.alt||'图片';$<HTMLDialogElement>('image-viewer').showModal();$('close-image').focus();
}
function showLoading(){loading.hidden=false;app.inert=true;app.setAttribute('aria-busy','true')}
function showLoadError(error:unknown){
 if(error instanceof Error)console.error('文档阅读器加载失败',{name:error.name,message:error.message,stack:error.stack});
 app.hidden=true;loading.hidden=false;loading.textContent='文档加载失败，请刷新重试。';
}
async function start(value:Payload){
 showLoading();
 payload=value;assetURL=createAssetLoader(value);projectMark=undefined;pageStore=createPageStore(value);prefetch?.dispose();prefetch=createPrefetcher(pageStore);
 document.querySelector<HTMLElement>('.brand-name')!.textContent=value.config.project.title;
 $('site-title').textContent=value.config.project.subtitle||value.config.project.title;
 $('go-home').setAttribute('aria-label',value.config.project.title+'，返回首页');
 $('go-home').title=value.config.project.title+'，返回首页';
 $('site-title').title=value.config.project.subtitle||value.config.project.title;
 $('open-content').textContent=value.config.mode==='documents'?'打开文档文件夹':'打开 content 文件夹';
 const brand=value.config.project.mark||value.config.project.logo;
 void (value.config.mode==='documents'||!brand?Promise.resolve(documentLogo):resolveResource(resource('/'+brand))).then(mark=>{
  if(payload!==value)return;projectMark=mark||documentLogo;$<HTMLImageElement>('site-logo').src=projectMark;$<HTMLLinkElement>('site-icon').href=projectMark;renderNav();
 }).catch(()=>{});
 searchController?.abort();searchController=undefined;searchIndex=undefined;
 const tree=buildDocumentTree(value.config,value.pages);
 ({roots,docs,navNodes,pageNodes}=tree);
 ids=[...docs.keys()].filter(id=>id!==home||!docs.get(id)?.generated);
 store=labelStore(runtime,value,ids,notice);
 await refreshLabels();
 if(labels.filter.name!=='all'&&!ids.some(id=>matches(markOf(labels,id),labels.filter.name))){
  const edit=makeEdit(labels,ids,{filter:'all'});if(edit)applyLabelChange(edit);
 }
 app.hidden=false;ready=true;
 window.addEventListener('pageshow',event=>{if(event.persisted)void refreshLabels()});
 window.addEventListener('focus',()=>void refreshLabels());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refreshLabels()});
 window.addEventListener('storage',event=>{if(!runtime&&event.key?.endsWith(':labels-v1'))void refreshLabels()});
 let initial=readRoute();if(!location.hash.startsWith('#/')&&!location.hash.startsWith('#doc=')&&saved.lastDoc&&docs.has(saved.lastDoc))initial={id:saved.lastDoc,anchor:''};
 const {refreshTree,...state}=history.state||{};
 const savedView=state.doc===initial.id&&state.tree;
 const preserveTree=Boolean(savedView||state.doc===initial.id&&Array.isArray(refreshTree));
 if(savedView)restoreView(state);
 else if(preserveTree)for(const id of refreshTree)if(typeof id==='string'&&navNodes.has(id))expanded.add(id);
 history.replaceState(state,'',routeURL(initial.id,initial.anchor));const initialScroll=savedView?state.scroll:initialOffset(initial.id,initial.anchor,state);
 await mount(initial.id,initialScroll==null?initial.anchor:'',initialScroll,preserveTree);loading.hidden=true;app.inert=false;app.removeAttribute('aria-busy');
}
document.addEventListener('click',event=>{
 const target=event.target as Element;if(target.closest('.skip-link')){event.preventDefault();article.focus({preventScroll:true});return}
 if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 const folder=target.closest<HTMLAnchorElement>('a[href^="#docpro-folder="]');
 if(folder){
  event.preventDefault();
  let id;try{id=decodeURIComponent(folder.getAttribute('href')!.slice(folderLinkPrefix.length))}catch{return}
  const toggle=$('wiki-nav').querySelector<HTMLButtonElement>('[data-toggle="'+CSS.escape(id)+'"]');if(!toggle)return;
  step(()=>{
   if(mobile())openNavDrawer();else setPanel('sidebar',false);
   toggleBranch(toggle);toggle.focus();
  });return;
 }
 const link=target.closest<HTMLAnchorElement>('a[href^="#/"]');if(!link)return;
 event.preventDefault();const parts=link.getAttribute('href')!.slice(2).split('/');let id='',anchor='';try{id=decodeURIComponent(parts[0]);anchor=decodeURIComponent(parts.slice(1).join('/'))}catch{return}
 navigate(id,anchor,{scroll:link.classList.contains('outline-title')||link.classList.contains('search-result')?0:undefined});
});
$('wiki-nav').addEventListener('click',event=>{
 const toggle=(event.target as Element).closest<HTMLButtonElement>('[data-toggle]');
 if(toggle)step(()=>toggleBranch(toggle));
});
function toggleBranch(toggle:HTMLButtonElement){
 const id=toggle.dataset.toggle!,node=navNodes.get(id);if(!node)return;
 expanded.has(id)?expanded.delete(id):expanded.add(id);const open=expanded.has(id);toggle.setAttribute('aria-expanded',String(open));
 if(!toggle.classList.contains('folder-link'))toggle.setAttribute('aria-label',(open?'收起':'展开')+node.title+'的子文档');
 toggle.closest('.tree-item')!.querySelector<HTMLElement>('.tree-children')!.hidden=!open;if(open&&mountedDoc===activeDoc)prefetch?.plan(prefetchPages(node.children));
 syncCollapseTree();
}
function hintedPage(target:EventTarget|null){
 if(!mountedDoc||mountedDoc!==activeDoc)return undefined;
 const link=target instanceof Element?target.closest<HTMLAnchorElement>('a[href^="#/"]'):null;if(!link)return undefined;
 try{const id=decodeURIComponent(link.getAttribute('href')!.slice(2).split('/')[0]),page=docs.get(id);return page?.body?{id,bytes:page.body.bytes}:undefined}catch{return undefined}
}
document.addEventListener('pointerover',event=>{const page=hintedPage(event.target);if(!page)return;clearTimeout(hoverTimer);hoverTimer=setTimeout(()=>prefetch?.hint(page),120)});
document.addEventListener('pointerout',()=>clearTimeout(hoverTimer));
document.addEventListener('focusin',event=>{const page=hintedPage(event.target);if(page)prefetch?.hint(page)});
$('collapse-tree').onclick=()=>{
 const action=treeBulkAction(shown,expanded);if(!action||search.value.trim())return;
 step(()=>{
  if(labels.filter.name==='all')applyTreeBulkAction(action,navNodes.values(),expanded);
  else changeFilteredBranches(action,shown,expanded);
  renderNav();persist();
 });
};
$('locate-document').onclick=()=>{
 const reset=activeDoc&&!selected.has(activeDoc)&&labels.filter.name!=='all';
 step(locateCurrentDocument,reset?makeEdit(labels,ids,{filter:'all'}):undefined);
};
$('go-home').onclick=()=>navigate(home,'',{scroll:0,clearSearch:true});
scroller.addEventListener('scroll',()=>{markOutline();clearTimeout(scrollTimer);scrollTimer=window.setTimeout(savePosition,160)},{passive:true});
for(const type of ['wheel','touchmove','docpro:scrollintent'])scroller.addEventListener(type,releaseHeading,{passive:true});
scroller.addEventListener('keydown',event=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)&&!(event.target as Element).closest('input,textarea,select,button,[contenteditable="true"]'))releaseHeading()});
$('back-to-top').addEventListener('click',()=>{
 if(!restoring&&scroller.scrollTop>0){
  savePosition();releaseHeading();
  history.pushState({...view(),scroll:0},'',location.href);
 }
},true);
let paneTimer=0;
for(const pane of [$('wiki-nav'),$('outline-nav')])pane.addEventListener('scroll',()=>{
 if(pane===wikiNav)treeScroll.read(pane.scrollTop);
 clearTimeout(paneTimer);paneTimer=window.setTimeout(rememberView,120);
},{passive:true});
window.addEventListener('pagehide',savePosition);window.addEventListener('popstate',routeFromHistory);
$('collapse-sidebar').onclick=()=>{if(mobile())closeMobile();else setPanel('sidebar',true);$('show-sidebar').focus()};
function openNavDrawer(){closeMobile();document.body.classList.add('nav-open');$('mobile-backdrop').hidden=false;workspace.inert=true;syncPanels()}
$('show-sidebar').onclick=()=>{if(mobile())openNavDrawer();else setPanel('sidebar',false);$('collapse-sidebar').focus()};
$('hide-outline').onclick=event=>{
 if(document.body.classList.contains('outline-open'))closeMobile();else setPanel('outline',true);
 const compact=compactOutline(),trigger=$(compact?'mobile-toc':'show-outline');
 if(!compact){
  // 展开按钮出现在鼠标下方时，布局变化触发的 pointerenter 不算重新悬停。
  const {left,right,top,bottom}=trigger.getBoundingClientRect();
  trigger.toggleAttribute('data-await-pointer-leave',event.detail>0&&event.clientX>=left&&event.clientX<right&&event.clientY>=top&&event.clientY<bottom);
 }
 trigger.focus({preventScroll:true});
};
function openOutlineDrawer(){
 closeMobile();document.body.classList.add('outline-open');$('mobile-backdrop').hidden=false;$('sidebar').inert=true;scroller.inert=true;topbar.inert=true;syncPanels();$('hide-outline').focus();
}
$('show-outline').onclick=()=>{if(compactOutline())openOutlineDrawer();else {setPanel('outline',false);$('hide-outline').focus()}};
$('mobile-toc').onclick=openOutlineDrawer;$('mobile-backdrop').onclick=closeMobile;
for(const id of ['collapse-sidebar','show-sidebar','hide-outline','show-outline','mobile-toc','mobile-backdrop']){
 const control=$(id),run=control.onclick!;
 control.onclick=event=>step(()=>run.call(control,event));
}
bindDirectoryPreview('sidebar',$('show-sidebar'),$('sidebar'),mobile);
bindDirectoryPreview('outline',$('show-outline'),$('outline'),compactOutline);
for(const breakpoint of ['(max-width: 760px)','(max-width: 1000px)'])matchMedia(breakpoint).addEventListener('change',()=>{clearDirectoryPreview();if(document.body.classList.contains('nav-open')||document.body.classList.contains('outline-open')){closeMobile();article.focus({preventScroll:true})}syncPanels()});
const moreMenu=$('reader-menu'),moreButton=$('more-actions');
const resetLabels=$<HTMLButtonElement>('reset-labels');
const articleFont=bindArticleFontSize($('font-controls'),article,markOutline,step);
function prepareReset(){
 const doc=activeDoc,version=generation;
 const edit=doc&&doc===mountedDoc&&!restoring?makeEdit(labels,ids,{doc,reset:true}):undefined;
 resetLabels.disabled=!edit;
 if(!edit)return null;
 return ()=>{
  if(moreMenu.hidden||resetLabels.disabled)return;
  closeMenu();moreButton.focus({preventScroll:true});
  // Refresh before recording history. The storage lock checks the same
  // document version, filter version and last match again at commit time.
  void refreshLabels(()=>{
   if(doc!==activeDoc||version!==generation||readRoute().id!==doc)return;
   if(!applyEdit(labels,edit)){notice('标记或筛选已更新，未重置');return}
   step(renderNav,edit);
  });
 };
}
function openMoreMenu(focus:boolean){
 globalNavigation?.close();resetLabels.onclick=prepareReset();
 moreMenu.hidden=false;moreMenu.scrollTop=0;moreButton.setAttribute('aria-expanded','true');
 const rect=moreButton.getBoundingClientRect(),viewport=window.visualViewport;
 const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
 const width=viewport?.width||innerWidth,height=viewport?.height||innerHeight;
 moreMenu.style.maxWidth=Math.max(0,width-16)+'px';moreMenu.style.maxHeight=Math.max(0,height-16)+'px';
 moreMenu.style.left=Math.max(left+8,Math.min((rect.left+rect.right-moreMenu.offsetWidth)/2,left+width-moreMenu.offsetWidth-8))+'px';moreMenu.style.right='auto';
 moreMenu.style.top=Math.max(top+8,Math.min(rect.bottom+8,top+height-moreMenu.offsetHeight-8))+'px';
 if(focus)moreMenu.querySelector<HTMLElement>('a[href],button:not([hidden]):not([disabled])')?.focus();
}
bindHoverMenu(moreButton,moreMenu,()=>!moreMenu.hidden,openMoreMenu,closeMenu);
for(const type of ['resize','blur','pagehide'])window.addEventListener(type,closeMenu);
window.visualViewport?.addEventListener('resize',closeMenu);
window.visualViewport?.addEventListener('scroll',closeMenu);
for(const type of ['click','focusin'])document.addEventListener(type,event=>{
 if(!moreMenu.hidden&&!(event.target as Element).closest('#reader-menu,#more-actions'))closeMenu();
});
$('download-markdown').onclick=closeMenu;
search.oninput=()=>{renderNav();rememberView()};
$('close-image').onclick=()=>$<HTMLDialogElement>('image-viewer').close();
$('image-viewer').addEventListener('click',event=>{if(event.target===$('image-viewer'))$<HTMLDialogElement>('image-viewer').close()});
$('image-viewer').addEventListener('close',()=>{$('viewer-image').removeAttribute('src');$<HTMLImageElement>('viewer-image').alt='';$('viewer-caption').textContent=''});
article.addEventListener('click',event=>{const image=(event.target as Element).closest<HTMLImageElement>('img');if(image&&!image.closest('a'))showImage(image)});
scroller.addEventListener('dblclick',recenterOutline);
article.addEventListener('keydown',event=>{if(event.target instanceof HTMLImageElement&&['Enter',' '].includes(event.key)){event.preventDefault();showImage(event.target)}});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!moreMenu.hidden){
  event.preventDefault();closeMenu();moreButton.focus({preventScroll:true});return;
 }
 if(event.key==='Escape'&&!document.querySelector('dialog[open]')){if(document.activeElement===search&&search.value){event.preventDefault();step(()=>{search.value='';renderNav()});return}closeMenu();step(closeMobile)}
 if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&!app.hidden&&loading.hidden&&!document.querySelector('dialog[open]')){event.preventDefault();step(showSearch)}
});
if(saved.sidebarCollapsed)setPanel('sidebar',true);if(saved.outlineCollapsed)setPanel('outline',true);
if(runtime)globalNavigation=initGlobalNavigation(runtime,async()=>{
 clearTimeout(scrollTimer);restoring=true;for(const id of Object.keys(positions))delete positions[id];delete saved.lastDoc;
 search.value='';expanded.clear();renderNav();history.replaceState({doc:home,scroll:0},'',routeURL(home));
 await mount(home,'',0);closeMobile();closeMenu();article.focus({preventScroll:true});
},()=>mountedDoc||activeDoc||home,()=>{
 savePosition();history.replaceState({...history.state,doc:activeDoc,refreshTree:[...expanded]},'',location.href);
 location.reload();
});
bindPaneResizers(app,`docpro:${initialConfig?.project.id||location.pathname}:pane-widths-v1`);
bindScrollIndicator($('outline-nav'),$('outline-scroll-indicator'),$('outline-nav'),true,'章节目录滚动位置');
const wikiNav=$('wiki-nav');
bindScrollIndicator(wikiNav,$('sidebar-scroll-indicator'),wikiNav,true,'项目目录滚动位置');
bindScrollIndicator(scroller,$('document-scroll-indicator'),article,true,'正文滚动位置',6);
void start(window.DOCPRO_CONTENT).catch(showLoadError);
