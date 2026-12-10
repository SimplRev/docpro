import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import tasks from 'markdown-it-task-lists';
import mark from 'markdown-it-mark';
import DOMPurify from 'dompurify';
import {installMath} from './math';
import {highlightSource,sourceCodeOptions,numberedCode,readMindTree,sourceMindmapTheme,rewriteMindmapLinks} from './source-rich-content';
import {renderWhenVisible} from './deferred-render';
import {bindDeferredResources,type ResourceResult} from './deferred-resource';
import 'highlight.js/styles/github.css';
import 'katex/dist/katex.min.css';
import './source-rich-content.css';
export const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
// ==text== syntax and <mark> rendering: https://github.com/markdown-it/markdown-it-mark
const md=new MarkdownIt({html:true,linkify:true,breaks:false}).use(footnote).use(tasks).use(installMath).use(mark);
md.renderer.rules.fence=(tokens,index)=>{
 const token=tokens[index],lang=token.info.trim().split(/\s/)[0].toLowerCase(),code=token.content;
 if(['mermaid','mindmap','markmap','jsmind'].includes(lang))return `<section class="diagram-frame"><div class="diagram-toolbar"><span>${lang==='mermaid'?'流程与关系图':'思维导图'}</span></div><pre data-diagram="${lang}">${escape(code)}</pre></section>`;
 const {language,html}=highlightSource(lang,code),options=sourceCodeOptions(tokens[index-1]?.type==='html_block'?tokens[index-1].content:'');
 return `<div class="code-block${options.numbered?' yq-numbered':''}${options.wrap?' yq-wrap':''}"><div class="code-toolbar"><span>${escape(lang||'text')}</span><button type="button" class="copy-code">复制</button></div><pre><code class="hljs language-${escape(language||'text')}">${options.numbered?numberedCode(html,options.ranges):html}</code></pre></div>`;
};
// 原生全屏不可用时移动现有图表到模态窗口，保留图表事件与缩放状态。
function bindDiagramExpansion(frame:HTMLElement,button:HTMLButtonElement):()=>void{
 let closeDialog:((restoreFocus?:boolean)=>void)|undefined,disposed=false;
 const showDialog=()=>{
  if(disposed||!frame.isConnected||closeDialog)return;
  const placeholder=document.createElement('div'),style=getComputedStyle(frame);
  placeholder.style.height=frame.getBoundingClientRect().height+'px';placeholder.style.margin=style.margin;
  const dialog=document.createElement('dialog');dialog.className='diagram-viewer';dialog.setAttribute('aria-label','图表放大');
  const header=document.createElement('div');header.className='diagram-viewer-header';
  const title=document.createElement('span');title.textContent='图表放大';
  const close=document.createElement('button');close.type='button';close.textContent='关闭放大';header.append(title,close);
  frame.replaceWith(placeholder);dialog.append(header,frame);document.body.append(dialog);
  let restored=false;
  const restore=(restoreFocus=true)=>{
   if(restored)return;restored=true;
   if(dialog.open)dialog.close();
   placeholder.replaceWith(frame);dialog.remove();button.textContent='全屏';closeDialog=undefined;
   if(restoreFocus&&button.isConnected)button.focus({preventScroll:true});
  };
  closeDialog=restore;button.textContent='退出放大';
  close.onclick=()=>restore();
  dialog.addEventListener('cancel',event=>{event.preventDefault();restore()});
  dialog.addEventListener('close',()=>restore());
  dialog.showModal();close.focus({preventScroll:true});
 };
 button.onclick=async()=>{
  if(closeDialog){closeDialog();return}
  if(document.fullscreenElement){await document.exitFullscreen();return}
  try{await frame.requestFullscreen()}catch{showDialog()}
 };
 return ()=>{disposed=true;closeDialog?.(false)};
}
let diagramId=0;
export async function renderMarkdown(container:HTMLElement,source:string,onLink:(link:string)=>ResourceResult,getDownloadName:(link:string)=>string|undefined=()=>undefined):Promise<()=>void>{
 container.innerHTML=DOMPurify.sanitize(md.render(source),{ADD_ATTR:['target','data-diagram'],ADD_TAGS:['details','summary']});
 // 来源栏只保留原文入口，不改写正文中的引用、图片或研究证据。
 const sourceLine=container.firstElementChild;
 if(sourceLine?.tagName==='P'&&/^来源[：:]/.test(sourceLine.textContent||'')){
  const rest=sourceLine.cloneNode(true) as HTMLElement;rest.querySelectorAll('a').forEach(link=>link.remove());
  const links=sourceLine.querySelectorAll<HTMLAnchorElement>('a[href^="https://"],a[href^="http://"]');
  if(links.length===1&&/^来源[：:]\s*[·|\s]*$/.test(rest.textContent||'')){
   const link=links[0];link.textContent='原文';link.target='_blank';link.rel='noopener noreferrer';
   sourceLine.replaceChildren(link);sourceLine.classList.add('source-reference');
  }
 }
 const cleanups:(()=>void)[]=[bindDeferredResources(container,onLink,getDownloadName)];
 for(const copy of container.querySelectorAll<HTMLButtonElement>('.copy-code'))copy.onclick=async()=>{
  const code=copy.closest('.code-block')!.querySelector('code')!.textContent||'';
  try{await navigator.clipboard.writeText(code);copy.textContent='已复制'}catch{const selection=window.getSelection(),range=document.createRange();range.selectNodeContents(copy.closest('.code-block')!.querySelector('code')!);selection?.removeAllRanges();selection?.addRange(range);copy.textContent='已选中'}
 };
 const diagrams=[...container.querySelectorAll<HTMLElement>('[data-diagram]')];
 for(const pre of diagrams){const frame=pre.closest<HTMLElement>('.diagram-frame')!;frame.dataset.diagramState='pending';pre.hidden=true}
 cleanups.push(renderWhenVisible(container,diagrams,async(pre,isCurrent)=>{
  const code=pre.textContent||'',kind=pre.dataset.diagram,frame=pre.closest<HTMLElement>('.diagram-frame')!;
  try{
   if(kind==='mermaid'){
    const {default:mermaid}=await import('mermaid');if(!isCurrent())return;
    mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral',fontFamily:'system-ui, sans-serif'});
    const result=await mermaid.render(`docpro-diagram-${++diagramId}`,code);
    if(!isCurrent())return;
    const canvas=document.createElement('div');canvas.className='diagram-canvas';canvas.innerHTML=result.svg;pre.replaceWith(canvas);result.bindFunctions?.(canvas);
   }else{
    const [{parse},{Markmap},{cardsTheme,classicTheme,treeLayout}]=await Promise.all([import('@markmap/parse'),import('@markmap/view'),import('@markmap/render')]);if(!isCurrent())return;
    const root=kind==='jsmind'?readMindTree(code):parse(code).root;
    await rewriteMindmapLinks(root,onLink);if(!isCurrent())return;
    const canvas=document.createElement('div');canvas.className='mindmap-canvas';const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('aria-label','可缩放和展开的思维导图');canvas.append(svg);pre.replaceWith(canvas);
    const map=Markmap.create(svg,root,{theme:kind==='jsmind'?sourceMindmapTheme(root,classicTheme):cardsTheme,layout:treeLayout,colorScheme:'light',...(kind==='jsmind'?{}:{foldLevel:2}),duration:0,fitMaxScale:1});
    const toolbar=frame.querySelector('.diagram-toolbar')!;
    for(const [label,fn] of [['放大',()=>map.zoomIn()],['缩小',()=>map.zoomOut()],['适应',()=>map.fit()],['展开',()=>{map.expandAll();map.fit()}],['收起',()=>{map.foldToLevel(1);map.fit()}]] as const){const button=document.createElement('button');button.textContent=label;button.onclick=fn;toolbar.append(button)}
    const observer=new ResizeObserver(()=>map.fit());observer.observe(canvas);cleanups.push(()=>{observer.disconnect();map.destroy()});
   }
   const button=document.createElement('button');button.type='button';button.textContent='全屏';frame.querySelector('.diagram-toolbar')!.append(button);cleanups.push(bindDiagramExpansion(frame,button));
  }catch{
   if(!isCurrent())return;
   pre.hidden=false;
   pre.removeAttribute('data-diagram');const label=document.createElement('span');label.className='diagram-error';label.textContent='图形未能解析，保留源内容';frame.prepend(label);
  }
  delete frame.dataset.diagramState;
 }));
 return ()=>cleanups.forEach(fn=>fn());
}
