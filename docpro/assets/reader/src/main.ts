import './style.css';
import type {Page,Payload,PrefixRule,RootIcon,DocConfig} from './types';
import {renderMarkdown,escape} from './render';
import {rootIcon} from './icons';
import {documentRole,headingRole} from './document-structure';
import {prefixNavigation,prefixedTitle,headingPrefixes,stripTitlePrefix} from './numbering';
import {createTextSearchIndex,searchDocuments,searchSnippet,highlightMatches,type SearchEntry} from './search';
import {bindBackToTop} from './back-to-top';
import {bindPaneResizers,isSidebarDrawer} from './pane-resize';
import {bindScrollIndicator} from './scroll-indicator';
import {applyTreeBulkAction,sectionLandingPages,treeBulkAction} from './navigation';
import {createAssetLoader} from './assets';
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
interface NavNode {order:number;id:string;title:string;icon?:RootIcon;pageId?:string;prefixRule?:PrefixRule;parent?:NavNode;children:NavNode[];depth:number}
let saved:SavedState={};
try{saved=JSON.parse(localStorage.getItem(storageKey)||'{}')||{}}catch{}
let outlineCollapsed=Boolean(saved.outlineCollapsed);
const positions:Record<string,number>=saved.positions&&typeof saved.positions==='object'?saved.positions:{};
const expanded=new Set<string>();
const folderLinkPrefix='#docpro-folder=';
const docs=new Map<string,Page>(),navNodes=new Map<string,NavNode>(),pageNodes=new Map<string,NavNode>();
let downloadURL:string|undefined;
let roots:NavNode[]=[],payload:Payload|undefined,current:Page|undefined,activeDoc:string|undefined,mountedDoc:string|undefined;
let searchIndex:SearchEntry[]|undefined,searchController:AbortController|undefined;
let assetURL:ReturnType<typeof createAssetLoader>,projectMark:string|undefined;
let pageStore:ReturnType<typeof createPageStore>,prefetch:ReturnType<typeof createPrefetcher>|undefined;
let hoverTimer:ReturnType<typeof setTimeout>|undefined;
let headings:HTMLElement[]=[],outlineLinks:HTMLAnchorElement[]=[],cleanup=()=>{},generation=0,restoring=false;
let explicitHeading:HTMLElement|undefined,headingFeedback:Animation|undefined;
let scrollTimer:number|undefined,routeFrame:number|undefined;
const mobile=()=>isSidebarDrawer(innerWidth);
const compactOutline=()=>matchMedia('(max-width: 1000px)').matches;
const routeURL=(id:string,anchor='')=>'#/'+encodeURIComponent(id)+(anchor?'/'+encodeURIComponent(anchor):'');
function readRoute(){
 if(location.hash.startsWith('#doc=')){const params=new URLSearchParams(location.hash.slice(1));const id=params.get('doc')||home;return {id:docs.has(id)?id:home,anchor:params.get('anchor')||''}}
 const parts=location.hash.slice(2).split('/');let id='',anchor='';
 try{id=decodeURIComponent(parts[0]||'');anchor=decodeURIComponent(parts.slice(1).join('/'))}catch{}
 return {id:docs.has(id)?id:home,anchor};
}
function persist(){
 if(!payload)return;
 try{localStorage.setItem(storageKey,JSON.stringify({lastDoc:activeDoc,positions,sidebarCollapsed:document.body.classList.contains('sidebar-collapsed'),outlineCollapsed}))}catch{}
}
function savePosition(){
 if(!activeDoc||restoring||!payload)return;
 positions[activeDoc]=scroller.scrollTop;history.replaceState({doc:activeDoc,scroll:scroller.scrollTop},'',location.href);persist();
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
 if(asset){const load=assetURL;return ()=>load(target.id).then(url=>{if(!url)return undefined;const resolved=new URL(url);resolved.hash=target.anchor;return resolved.href})}
 // 未收入内容包的本地链接没有可访问的目标，避免落回维护机器路径。
 return undefined;
}
function resolveResource(value:ResourceResult):Promise<string|undefined>{return typeof value==='function'?value():Promise.resolve(value)}
function downloadName(href:string,page:Page):string|undefined{
 const target=resourceIdentity(href,page);if(!target||!payload)return undefined;
 const asset=payload.assets[target.id];
 return asset&&!/^(?:image\/|video\/|audio\/|application\/pdf(?:;|$))/i.test(asset.mime)?target.id.split('/').pop():undefined;
}
function buildNavModel(){
 navNodes.clear();pageNodes.clear();
 const node=(id:string,title:string,parent?:NavNode):NavNode=>{const value:NavNode={order:0,id,title,parent,children:[],prefixRule:{identity:true},depth:parent?parent.depth+1:0};navNodes.set(id,value);return value};
 if(payload!.config.mode==='documents'){
  const addDirectory=(entry:NonNullable<DocConfig['tree']>[number],parent?:NavNode):NavNode=>{
   const value=node(entry.id,entry.title,parent);value.icon=entry.kind;
   if(entry.kind==='document'&&entry.pageId){value.pageId=entry.pageId;pageNodes.set(entry.pageId,value)}
   value.children=entry.children.map(child=>addDirectory(child,value));return value;
  };
  roots=(payload!.config.tree||[]).map(entry=>addDirectory(entry));
  $('doc-count').textContent=[...docs.values()].filter(page=>!page.generated).length+' 篇文档';return;
 }
 const add=(parent:NavNode,pages:Page[],prefix:string)=>{
  const direct=pages.filter(page=>page.id.startsWith(prefix)&&!page.id.slice(prefix.length).includes('/')).sort((a,b)=>a.id.localeCompare(b.id,'zh-CN',{numeric:true}));
  for(const page of direct){const child=node(page.id,page.presentation?.displayTitle||page.title,parent);child.prefixRule=page.presentation?.nav;child.order=page.presentation!.order!;child.pageId=page.id;parent.children.push(child);pageNodes.set(page.id,child)}
  const folders=[...new Set(pages.filter(page=>page.id.startsWith(prefix)&&page.id.slice(prefix.length).includes('/')).map(page=>page.id.slice(prefix.length).split('/')[0]))].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
  for(const folder of folders){const child=node('folder:'+prefix+folder+'/',folder.replace(/^\d+-/,''),parent),role=documentRole(prefix+folder+'/',payload!.config.documents);child.prefixRule=role.nav;child.order=role.order;if(role.displayTitle)child.title=role.displayTitle;add(child,pages,prefix+folder+'/');parent.children.push(child)}
  parent.children.sort((a,b)=>a.order-b.order);
 };
 const sections=payload!.config.sections;
 const landingPages=sectionLandingPages(sections,new Set(docs.keys()));
 roots=sections.map(section=>{
  const root=node('section:'+section.id,section.title);root.icon=section.icon;
  const pages=[...docs.values()].filter(page=>page.section===section.id&&!page.sourceOnly&&page.id!==home);
  add(root,pages,'content/'+section.id+'/');
  root.pageId=landingPages.get(section.id)||root.pageId;
  return root;
 });
 // 来源教程的父子文档关系独立于磁盘目录；配置层已排除循环与跨分类引用。
 for(const page of docs.values()){
  const child=pageNodes.get(page.id),parent=page.presentation?.parent?pageNodes.get(page.presentation.parent):undefined;
  if(!child||!parent||child===parent||!child.parent)continue;
  child.parent.children=child.parent.children.filter(item=>item!==child);child.parent=parent;parent.children.push(child);
 }
 const orderTree=(node:NavNode,depth:number)=>{node.depth=depth;node.children.sort((a,b)=>a.order-b.order);node.children.forEach(child=>orderTree(child,depth+1))};
 roots.forEach(root=>orderTree(root,0));
 const prefixes=prefixNavigation(roots);
 // Remove only the visible wrapper, after numbering and document parenting.
 roots=roots.flatMap((section,index)=>{
  if(sections[index].showChildrenAtRoot!==true)return [section];
  navNodes.delete(section.id);
  for(const child of section.children){
   child.parent=undefined;
   if(!child.pageId)child.icon=payload!.config.documents[child.id.slice('folder:'.length)]?.icon;
   orderTree(child,0);
  }
  return section.children;
 });
 for(const page of docs.values()){const prefix=prefixes.get(page.id);if(page.id!==home&&prefix!==undefined)page.title=prefixedTitle(page.presentation?.displayTitle||page.title,prefix)}
 $('doc-count').textContent=[...docs.values()].filter(page=>!page.sourceOnly).length+' 篇项目文档';
}
function prefetchPages(nodes:readonly NavNode[]){
 return directPageIds(nodes).flatMap(id=>{const page=docs.get(id);return page?.body?[{id,bytes:page.body.bytes}]:[]});
}
function prefetchChildren(id:string){
 const node=roots.find(root=>root.pageId===id)||pageNodes.get(id);
 prefetch?.plan(prefetchPages(id===home?roots:node?.children||[]));
}
function renderNav(){
 if(renderSearch()){syncNav();return}
 $('search-status').hidden=true;
 const row=(node:NavNode):string=>{
  const open=expanded.has(node.id),folder=!node.pageId||(payload?.config.mode!=='documents'&&node.id.startsWith('section:')),title=escape(node.title),id=escape(node.id);
  const toggleAttrs=`data-toggle="${id}" aria-expanded="${open}"`;
  const chevron='<svg aria-hidden="true"><use href="#i-chevron"/></svg>';
  const glyph=folder?(node.depth===0&&node.icon?node.icon:'folder'):'document';
  const icon=`<span class="doc-icon" aria-hidden="true">${rootIcon(glyph,projectMark,payload?.icons)}</span>`;
  const count=folder||node.children.length>0?node.children.length:undefined;
  const description=count===undefined?'':` aria-description="${count} 个直属条目"`;
  const label=`${icon}<span class="doc-label">${title}</span>${count===undefined?'':`<span class="doc-count" aria-hidden="true">${count}</span>`}`;
  const header=folder
   ?`<button type="button" class="doc-link folder-link" ${toggleAttrs} title="${title}"${description}><span class="tree-toggle" aria-hidden="true">${chevron}</span>${label}</button>`
   :`${node.children.length?`<button type="button" class="tree-toggle" ${toggleAttrs} aria-label="${open?'收起':'展开'}${title}的子文档">${chevron}</button>`:'<span class="tree-toggle-spacer"></span>'}<a class="doc-link" href="${routeURL(node.pageId!)}" data-doc="${escape(node.pageId!)}" title="${title}"${description}>${label}</a>`;
  return `<div class="tree-item" style="--tree-depth:${node.depth}" data-doc="${escape(node.pageId||'')}"><div class="tree-row">${header}</div>${folder||node.children.length?`<div class="tree-children" ${open?'':'hidden'}>${node.children.map(row).join('')}</div>`:''}</div>`;
 };
 $('wiki-nav').innerHTML=roots.map(row).join('');syncNav();
}
function syncCollapseTree(){
 const button=$<HTMLButtonElement>('collapse-tree'), action=search.value.trim()?undefined:treeBulkAction(roots,expanded);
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
function releaseHeading(){explicitHeading=undefined;markOutline()}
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
  // 站内文档切换不加载新网页，复用阅读位置识别已读，不另建历史。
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
 if(target){let parent=target.parentElement;while(parent&&parent!==article){if(parent instanceof HTMLDetailsElement)parent.open=true;parent=parent.parentElement}scroller.scrollTop+=target.getBoundingClientRect().top-scroller.getBoundingClientRect().top-32}
 else scroller.scrollTop=position??(anchor?0:positions[id]||0);
 const selected=target||(focusAnchor?article.querySelector<HTMLElement>('[id="'+CSS.escape(focusAnchor)+'"]'):null);
 explicitHeading=headings.find(heading=>heading===selected||Boolean(selected&&heading.contains(selected)));
 if(target&&explicitHeading)revealHeading(explicitHeading);
 requestAnimationFrame(()=>{if(operation!==generation)return;restoring=false;markOutline();updateBackToTop();savePosition();prefetchChildren(id);globalNavigation?.align();void globalNavigation?.recordFocus(location.hash)});syncNav();
}
function navigate(id:string,anchor='',options:{scroll?:number}={}){
 if(!docs.has(id))return;savePosition();const url=routeURL(id,anchor);if(location.hash!==url)history.pushState({doc:id},'',url);
 void mount(id,anchor,options.scroll);closeMobile();closeMenu();article.focus({preventScroll:true});
}
function routeFromHistory(){
 if(!payload)return;if(routeFrame!==undefined)cancelAnimationFrame(routeFrame);
 routeFrame=requestAnimationFrame(()=>{const {id,anchor}=readRoute();const position=history.state?.doc===id?history.state.scroll:undefined;void mount(id,position==null?anchor:'',position);closeMobile()});
}
function closeMenu(){ $('reader-menu').hidden=true;$('more-actions').setAttribute('aria-expanded','false') }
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
 const {terms,total,matches}=searchDocuments(searchIndex,search.value);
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
 docs.clear();for(const doc of value.pages)docs.set(doc.id,doc);app.hidden=false;buildNavModel();
 let initial=readRoute();if(!location.hash.startsWith('#/')&&!location.hash.startsWith('#doc=')&&saved.lastDoc&&docs.has(saved.lastDoc))initial={id:saved.lastDoc,anchor:''};
 const {refreshTree,...state}=history.state||{};
 const preserveTree=state.doc===initial.id&&Array.isArray(refreshTree);
 if(preserveTree)for(const id of refreshTree)if(typeof id==='string'&&navNodes.has(id))expanded.add(id);
 history.replaceState(state,'',routeURL(initial.id,initial.anchor));const initialScroll=state.doc===initial.id?state.scroll:undefined;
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
  if(mobile())openNavDrawer();else setPanel('sidebar',false);
  toggle.click();toggle.focus();return;
 }
 const link=target.closest<HTMLAnchorElement>('a[href^="#/"]');if(!link)return;
 event.preventDefault();const parts=link.getAttribute('href')!.slice(2).split('/');let id='',anchor='';try{id=decodeURIComponent(parts[0]);anchor=decodeURIComponent(parts.slice(1).join('/'))}catch{return}
 navigate(id,anchor,{scroll:link.classList.contains('outline-title')||link.classList.contains('search-result')?0:undefined});
});
$('wiki-nav').addEventListener('click',event=>{
 const toggle=(event.target as Element).closest<HTMLButtonElement>('[data-toggle]');if(!toggle)return;const id=toggle.dataset.toggle!,node=navNodes.get(id);if(!node)return;
 expanded.has(id)?expanded.delete(id):expanded.add(id);const open=expanded.has(id);toggle.setAttribute('aria-expanded',String(open));
 if(!toggle.classList.contains('folder-link'))toggle.setAttribute('aria-label',(open?'收起':'展开')+node.title+'的子文档');
 toggle.closest('.tree-item')!.querySelector<HTMLElement>('.tree-children')!.hidden=!open;if(open&&mountedDoc===activeDoc)prefetch?.plan(prefetchPages(node.children));
 syncCollapseTree();
});
function hintedPage(target:EventTarget|null){
 if(!mountedDoc||mountedDoc!==activeDoc)return undefined;
 const link=target instanceof Element?target.closest<HTMLAnchorElement>('a[href^="#/"]'):null;if(!link)return undefined;
 try{const id=decodeURIComponent(link.getAttribute('href')!.slice(2).split('/')[0]),page=docs.get(id);return page?.body?{id,bytes:page.body.bytes}:undefined}catch{return undefined}
}
document.addEventListener('pointerover',event=>{const page=hintedPage(event.target);if(!page)return;clearTimeout(hoverTimer);hoverTimer=setTimeout(()=>prefetch?.hint(page),120)});
document.addEventListener('pointerout',()=>clearTimeout(hoverTimer));
document.addEventListener('focusin',event=>{const page=hintedPage(event.target);if(page)prefetch?.hint(page)});
$('collapse-tree').onclick=()=>{
 const action=treeBulkAction(roots,expanded);if(!action||search.value.trim())return;
 applyTreeBulkAction(action,navNodes.values(),expanded);renderNav();persist();
};
$('locate-document').onclick=locateCurrentDocument;
$('go-home').onclick=()=>{search.value='';renderNav();navigate(home,'',{scroll:0})};
scroller.addEventListener('scroll',()=>{markOutline();clearTimeout(scrollTimer);scrollTimer=window.setTimeout(savePosition,160)},{passive:true});
for(const type of ['wheel','touchmove','docpro:scrollintent'])scroller.addEventListener(type,releaseHeading,{passive:true});
scroller.addEventListener('keydown',event=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)&&!(event.target as Element).closest('input,textarea,select,button,[contenteditable="true"]'))releaseHeading()});
$('back-to-top').addEventListener('click',releaseHeading);
window.addEventListener('pagehide',savePosition);window.addEventListener('popstate',routeFromHistory);window.addEventListener('hashchange',routeFromHistory);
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
bindDirectoryPreview('sidebar',$('show-sidebar'),$('sidebar'),mobile);
bindDirectoryPreview('outline',$('show-outline'),$('outline'),compactOutline);
for(const breakpoint of ['(max-width: 760px)','(max-width: 1000px)'])matchMedia(breakpoint).addEventListener('change',()=>{clearDirectoryPreview();if(document.body.classList.contains('nav-open')||document.body.classList.contains('outline-open')){closeMobile();article.focus({preventScroll:true})}syncPanels()});
const moreMenu=$('reader-menu'),moreButton=$('more-actions');
function openMoreMenu(focus:boolean){
 globalNavigation?.close();moreMenu.hidden=false;moreButton.setAttribute('aria-expanded','true');
 const rect=moreButton.getBoundingClientRect();
 moreMenu.style.left=Math.max(8,Math.min((rect.left+rect.right-moreMenu.offsetWidth)/2,innerWidth-moreMenu.offsetWidth-8))+'px';moreMenu.style.right='auto';
 moreMenu.style.top=Math.max(8,Math.min(rect.bottom+8,innerHeight-moreMenu.offsetHeight-8))+'px';
 if(focus)moreMenu.querySelector<HTMLElement>('a[href],button:not([hidden]):not([disabled])')?.focus();
}
bindHoverMenu(moreButton,moreMenu,()=>!moreMenu.hidden,openMoreMenu,closeMenu);
window.addEventListener('resize',closeMenu);
document.addEventListener('click',event=>{if(!(event.target as Element).closest('#reader-menu,#more-actions'))closeMenu()});
$('download-markdown').onclick=closeMenu;
search.oninput=()=>renderNav();
$('close-image').onclick=()=>$<HTMLDialogElement>('image-viewer').close();
$('image-viewer').addEventListener('click',event=>{if(event.target===$('image-viewer'))$<HTMLDialogElement>('image-viewer').close()});
$('image-viewer').addEventListener('close',()=>{$('viewer-image').removeAttribute('src');$<HTMLImageElement>('viewer-image').alt='';$('viewer-caption').textContent=''});
article.addEventListener('click',event=>{const image=(event.target as Element).closest<HTMLImageElement>('img');if(image&&!image.closest('a'))showImage(image)});
scroller.addEventListener('dblclick',recenterOutline);
article.addEventListener('keydown',event=>{if(event.target instanceof HTMLImageElement&&['Enter',' '].includes(event.key)){event.preventDefault();showImage(event.target)}});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!document.querySelector('dialog[open]')){if(document.activeElement===search&&search.value){event.preventDefault();search.value='';renderNav();return}closeMenu();closeMobile()}
 if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&!app.hidden&&loading.hidden&&!document.querySelector('dialog[open]')){event.preventDefault();showSearch()}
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
