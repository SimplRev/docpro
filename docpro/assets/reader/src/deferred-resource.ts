import {renderWhenVisible} from './deferred-render';

export type ResourceResult=string|undefined|(()=>Promise<string|undefined>);

/** 附件仅在点击时加载，图片和媒体临近视口时加载；正文导航始终同步。 */
export function bindDeferredResources(container:HTMLElement,onLink:(href:string)=>ResourceResult,getDownloadName:(href:string)=>string|undefined=()=>undefined):()=>void{
 let disposed=false;
 const current=()=>!disposed&&container.isConnected;
 const configure=(anchor:HTMLAnchorElement,url:string,download?:string)=>{
  anchor.href=url;
  if((/^https?:/.test(anchor.href)&&new URL(anchor.href).origin!==location.origin)||anchor.href.startsWith('blob:')||/references\/.*\.(?:html|pdf)(?:#|$)/i.test(anchor.href)){anchor.target='_blank';anchor.rel='noopener noreferrer'}
  if(download&&(anchor.href.startsWith('blob:')||new URL(anchor.href,location.origin).origin===location.origin)){anchor.download=download;anchor.removeAttribute('target')}
 };
 for(const anchor of container.querySelectorAll<HTMLAnchorElement>('a[href]')){
  const href=anchor.getAttribute('href')!,resolved=onLink(href),download=getDownloadName(href);
  if(resolved===undefined){const label=document.createElement('span');label.title='原始文件未包含在阅读包中';label.append(...anchor.childNodes);
   if(href.endsWith('#docpro-save'))label.append('（保存副本缺失，请查看预览或索取完整手册）');
   anchor.replaceWith(label);continue}
  if(typeof resolved==='string'){configure(anchor,resolved,download);continue}
  anchor.href='#';anchor.dataset.assetState='pending';
  let pending=false;
  const open=(event:MouseEvent)=>{
   if(event.button!==0&&event.button!==1)return;
   event.preventDefault();event.stopPropagation();if(pending)return;
   pending=true;anchor.setAttribute('aria-busy','true');
   // 保留用户手势，避免附件加载完再打开预览被浏览器当作弹窗拦截。
   const preview=download?null:window.open('about:blank','_blank');if(preview)preview.opener=null;
   void resolved().then(url=>{
    if(!current()){preview?.close();return}
    if(!url)throw new Error('附件未包含在阅读包中');
    configure(anchor,url,download);if(!download){anchor.target='_blank';anchor.rel='noopener noreferrer'}
    anchor.onclick=null;anchor.onauxclick=null;delete anchor.dataset.assetState;
    if(preview)preview.location.replace(url);else if(download)anchor.click();else anchor.title='附件已准备，再次点击打开';
   }).catch(()=>{preview?.close();if(current()){anchor.dataset.assetState='error';anchor.title='附件加载失败，点击重试'}}).finally(()=>{pending=false;anchor.removeAttribute('aria-busy')});
  };
  anchor.onclick=open;anchor.onauxclick=open;
 }
 const deferred=new Map<HTMLElement,()=>Promise<string|undefined>>();
 for(const image of container.querySelectorAll<HTMLImageElement>('img[src]')){
  const resolved=onLink(image.getAttribute('src')!);
  if(resolved===undefined){const label=document.createElement('span');label.textContent=image.alt||'原始图片未包含在阅读包中';label.title='原始文件未包含在阅读包中';image.replaceWith(label);continue}
  image.loading='lazy';image.tabIndex=0;image.setAttribute('role','button');image.setAttribute('aria-label',`${image.alt||'图片'}，点击放大`);
  if(typeof resolved==='string')image.src=resolved;
  else{image.removeAttribute('src');image.dataset.assetState='pending';image.setAttribute('aria-busy','true');deferred.set(image,resolved)}
 }
 const stop=renderWhenVisible(container,[...deferred.keys()],async(item,isCurrent)=>{
  const image=item as HTMLImageElement;
  try{const url=await deferred.get(image)!();if(!isCurrent())return;if(!url)throw new Error('图片未包含在阅读包中');image.src=url;delete image.dataset.assetState}
  catch{if(isCurrent()){image.dataset.assetState='error';image.alt=(image.alt||'图片')+'（加载失败，请重新打开文档）'}}
  finally{if(isCurrent())image.removeAttribute('aria-busy')}
 });
 const mediaResources=new Map<HTMLMediaElement,{element:HTMLElement;attribute:string;resolved:ResourceResult}[]>();
 for(const media of container.querySelectorAll<HTMLMediaElement>('video,audio')){
  const assignments:{element:HTMLElement;attribute:string;resolved:ResourceResult}[]=[];
  media.autoplay=false;media.removeAttribute('autoplay');media.preload='metadata';
  for(const [element,attribute] of [[media,'src'],[media,'poster'],...[...media.querySelectorAll<HTMLSourceElement>('source[src]')].map(source=>[source,'src'])] as [HTMLElement,string][]){
   const href=element.getAttribute(attribute);if(!href)continue;
   assignments.push({element,attribute,resolved:onLink(href)});element.removeAttribute(attribute);
  }
  if(assignments.length){mediaResources.set(media,assignments);media.dataset.assetState='pending';media.setAttribute('aria-busy','true')}
 }
 const stopMedia=renderWhenVisible(container,[...mediaResources.keys()],async(item,isCurrent)=>{
  const media=item as HTMLMediaElement,assignments=mediaResources.get(media)!;
  const urls=await Promise.all(assignments.map(async({resolved})=>{try{return typeof resolved==='function'?await resolved():resolved}catch{return undefined}}));
  if(!isCurrent())return;
  let playable=false;
  assignments.forEach(({element,attribute},index)=>{if(urls[index]){element.setAttribute(attribute,urls[index]!);if(attribute==='src')playable=true}});
  if(playable){media.load();delete media.dataset.assetState}
  else{media.dataset.assetState='error';media.title='媒体加载失败，请重新打开文档'}
  media.removeAttribute('aria-busy');
 });
 return ()=>{
  disposed=true;stop();stopMedia();
  for(const [media,assignments] of mediaResources){media.pause();for(const {element,attribute} of assignments)element.removeAttribute(attribute);media.load()}
 };
}
