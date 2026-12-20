import type {NavNode} from './document-tree';
import type {Payload} from './types';
import {rootIcon} from './icons.ts';
import {escape,routeURL} from './html.ts';

export function mediaGlyph(node?:NavNode){
 const kind=node?.mediaIcon;
 if(!kind)return '';
 const label=kind==='video'?'视频笔记':'图片或文字笔记';
 return `<span class="doc-icon" data-media="${kind}" role="img" aria-label="${label}" style="vertical-align:middle">${rootIcon(kind)}</span>`;
}

export function renderDocumentTree(roots:readonly NavNode[],expanded:ReadonlySet<string>,
                                    projectMark?:string,icons?:Payload['icons']){
 const row=(node:NavNode):{html:string;files:number}=>{
  const children=node.children.map(row);
  const files=children.reduce((sum,child)=>sum+child.files,0);
  const open=expanded.has(node.id),folder=node.kind==='folder',title=escape(node.title),id=escape(node.id);
  const toggleAttrs=`data-toggle="${id}" aria-expanded="${open}"`;
  const chevron='<svg aria-hidden="true"><use href="#i-chevron"/></svg>';
  const glyph=folder?(node.depth===0&&node.icon?node.icon:'folder'):'document';
  const icon=mediaGlyph(node)||`<span class="doc-icon" aria-hidden="true">${rootIcon(glyph,projectMark,icons)}</span>`;
  const count=folder||node.children.length>0?files:undefined;
  const description=count===undefined?'':` aria-description="${count} 个文件"`;
  const label=`${icon}<span class="doc-label">${title}</span>${count===undefined?'':`<span class="doc-count" aria-hidden="true">${count}</span>`}`;
  const header=folder
   ?`<button type="button" class="doc-link folder-link" ${toggleAttrs} title="${title}"${description}><span class="tree-toggle" aria-hidden="true">${chevron}</span>${label}</button>`
   :`${node.children.length?`<button type="button" class="tree-toggle" ${toggleAttrs} aria-label="${open?'收起':'展开'}${title}的子文档">${chevron}</button>`:'<span class="tree-toggle-spacer"></span>'}<a class="doc-link" href="${routeURL(node.pageId!)}" data-doc="${escape(node.pageId!)}" title="${title}"${description}>${label}</a>`;
  const html=`<div class="tree-item" style="--tree-depth:${node.depth}" data-doc="${escape(node.pageId||'')}"><div class="tree-row">${header}</div>${folder||node.children.length?`<div class="tree-children" ${open?'':'hidden'}>${children.map(child=>child.html).join('')}</div>`:''}</div>`;
  return {html,files:files+(folder?0:1)};
 };
 return roots.map(node=>row(node).html).join('');
}
