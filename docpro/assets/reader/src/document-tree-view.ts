import type {NavNode} from './document-tree';
import type {Payload} from './types';
import {rootIcon} from './icons.ts';
import {escape,routeURL} from './html.ts';

export function renderDocumentTree(roots:readonly NavNode[],expanded:ReadonlySet<string>,
                                    projectMark?:string,icons?:Payload['icons']){
 const row=(node:NavNode):string=>{
  const open=expanded.has(node.id),folder=node.kind==='folder',title=escape(node.title),id=escape(node.id);
  const toggleAttrs=`data-toggle="${id}" aria-expanded="${open}"`;
  const chevron='<svg aria-hidden="true"><use href="#i-chevron"/></svg>';
  const glyph=folder?(node.depth===0&&node.icon?node.icon:'folder'):'document';
  const icon=`<span class="doc-icon" aria-hidden="true">${rootIcon(glyph,projectMark,icons)}</span>`;
  const count=folder||node.children.length>0?node.children.length:undefined;
  const description=count===undefined?'':` aria-description="${count} 个直属条目"`;
  const label=`${icon}<span class="doc-label">${title}</span>${count===undefined?'':`<span class="doc-count" aria-hidden="true">${count}</span>`}`;
  const header=folder
   ?`<button type="button" class="doc-link folder-link" ${toggleAttrs} title="${title}"${description}><span class="tree-toggle" aria-hidden="true">${chevron}</span>${label}</button>`
   :`${node.children.length?`<button type="button" class="tree-toggle" ${toggleAttrs} aria-label="${open?'收起':'展开'}${title}的子文档">${chevron}</button>`:'<span class="tree-toggle-spacer"></span>'}<a class="doc-link" href="${routeURL(node.pageId!)}" data-doc="${escape(node.pageId!)}" title="${title}"${description}>${label}</a>`;
  return `<div class="tree-item" style="--tree-depth:${node.depth}" data-doc="${escape(node.pageId||'')}"><div class="tree-row">${header}</div>${folder||node.children.length?`<div class="tree-children" ${open?'':'hidden'}>${node.children.map(row).join('')}</div>`:''}</div>`;
 };
 return roots.map(row).join('');
}
