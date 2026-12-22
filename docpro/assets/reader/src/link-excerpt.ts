import {previewMarkup} from './render';
import {assignHeadings,nextSection} from './reader-headings';
import type {Page} from './types';

export interface LinkExcerpt {title:string;body:DocumentFragment}

function simplify(root:HTMLElement){
 for(const node of root.querySelectorAll('input'))node.replaceWith(node.hasAttribute('checked')?'☑ ':'☐ ');
 for(const node of root.querySelectorAll('img,video,audio,.diagram-frame,svg:not(.katex svg)')){
  const name=node.matches('img')?'图片':node.matches('video')?'视频':node.matches('audio')?'音频':'图表';
  const note=document.createElement('span');
  note.className='excerpt-media';
  note.textContent=name+' · '+(node.getAttribute('alt')||node.querySelector('.diagram-toolbar')?.textContent||'打开原文查看');
  node.replaceWith(note);
 }
}

// Range 也可截取列表和嵌套 HTML 里的标题，边界与阅读器最终 DOM 一致。
export function linkExcerpt(markdown:string,page:Page,anchor:string,home:string,plain:boolean):LinkExcerpt|undefined{
 const raw=plain&&!page.generated;
 const root=previewMarkup(raw?markdown:markdown.replace(/^#\s+[^\n]+\n/,''));
 assignHeadings(root,page,home,plain);
 simplify(root);
 const headings=[...root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')];
 function section(start?:HTMLElement,stop?:HTMLElement){
  const range=document.createRange();
  range.selectNodeContents(root);
  if(start)range.setStartAfter(start);
  if(stop)range.setEndBefore(stop);
  return range.cloneContents();
 }
 let body:DocumentFragment,title=page.title;
 if(anchor){
  const index=headings.findIndex(h=>h.id===anchor);
  if(index<0)return;
  const heading=headings[index];
  title=heading.textContent?.trim()||title;
  body=section(heading,nextSection(headings,index));
 }else{
  // 纯文档的首个一级标题作为页名，避免导言重复显示标题。
  const first=headings[0];
  const heading=raw&&first?.tagName==='H1'&&root.firstElementChild===first?headings.shift():undefined;
  if(heading?.textContent?.trim())title=heading.textContent.trim();
  body=section(heading,headings[0]);
  if(!body.textContent?.trim()){
   const i=headings.findIndex((h,i)=>section(h,headings[i+1]).textContent?.trim());
   if(i<0)return;
   const h=headings[i];
   body=section(h,nextSection(headings,i));
   body.prepend(h.cloneNode(true));
  }
 }
 if(!body.textContent?.trim())return;
 for(const node of body.querySelectorAll('[id]'))node.removeAttribute('id');
 for(const table of body.querySelectorAll('table')){
  const wrap=document.createElement('div');wrap.className='excerpt-table';
  table.replaceWith(wrap);wrap.append(table);
 }
 return {title,body};
}
