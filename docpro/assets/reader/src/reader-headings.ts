import type {Page} from './types';
import {headingRole} from './document-structure.ts';
import {prefixedTitle,headingPrefixes,stripTitlePrefix} from './numbering.ts';

// 子标题属于目标节，直到同级或更高一级标题才结束。
export function nextSection<T extends {tagName:string}>(headings:readonly T[],index:number):T|undefined{
 for(let i=index+1;i<headings.length;i++){
  if(headings[i].tagName<=headings[index].tagName)return headings[i];
 }
}

// 章节锚点与展示编号由正文和临时节选共用。
export function assignHeadings(article:HTMLElement,doc:Page,home:string,plain:boolean){
 const used=new Map<string,number>();
 const selector=plain?'h1:not(.document-title),h2,h3,h4,h5,h6':'h2,h3,h4,h5,h6';
 article.querySelectorAll<HTMLElement>(selector).forEach((heading,index)=>{
  const slug=(heading.textContent||'').trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s+/g,'-')||'section-'+index;
  const count=used.get(slug)||0;used.set(slug,count+1);heading.id ||= slug+(count?'-'+count:'');
 });
 if(plain)return;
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
