import type {DirectoryNode,DocConfig,Page,PrefixRule,RootIcon} from './types';
import {sectionLandingPages} from './navigation.ts';
import {documentRole} from './document-structure.ts';
import {prefixNavigation,prefixedTitle} from './numbering.ts';

export interface NavNode {
 kind:DirectoryNode['kind'];
 id:string;
 title:string;
 pageId?:string;
 icon?:RootIcon;
 mediaIcon?:DirectoryNode["mediaIcon"];
 parent?:NavNode;
 children:NavNode[];
 depth:number;
 order:number;
 prefixRule?:PrefixRule;
}

function orderTree(node:NavNode,depth:number){
 node.depth=depth;
 node.children.sort((a,b)=>a.order-b.order);
 for(const child of node.children)orderTree(child,depth+1);
}

/** Project-specific builders share the same indices, without editing source pages. */
export function buildDocumentTree(config:DocConfig,pages:readonly Page[]){
 const docs=new Map(pages.map(page=>[page.id,page]));
 const navNodes=new Map<string,NavNode>(),pageNodes=new Map<string,NavNode>();
 function add(kind:NavNode['kind'],id:string,title:string,parent?:NavNode,pageId?:string){
  const item:NavNode={kind,id,title,parent,pageId,children:[],order:0,depth:parent?parent.depth+1:0};
  navNodes.set(id,item);
  if(kind==='document'&&pageId)pageNodes.set(pageId,item);
  parent?.children.push(item);
  return item;
 }
 if(config.mode==='documents'){
  function visit(entry:DirectoryNode,parent?:NavNode):NavNode{
   const node=add(entry.kind,entry.id,entry.title,parent,entry.pageId);
   if(entry.kind==='document'&&(entry.mediaIcon==='video'||entry.mediaIcon==='image'))node.mediaIcon=entry.mediaIcon;
   for(const child of entry.children)visit(child,node);
   return node;
  }
  const roots=(config.tree||[]).map(entry=>visit(entry));
  return {roots,docs,navNodes,pageNodes,count:pages.filter(p=>!p.generated).length};
 }

 const landing=sectionLandingPages(config.sections,new Set(docs.keys()));
 const sections=config.sections.map(section=>{
  const root=add('folder','section:'+section.id,section.title,undefined,landing.get(section.id));
  root.icon=section.icon;
  return root;
 });
 // Build each directory once; do not rescan every page for every folder.
 const natural=new Intl.Collator('zh-CN',{numeric:true});
 for(const page of pages){
  if(page.sourceOnly||page.id===config.home)continue;
  let parent=navNodes.get('section:'+page.section);
  let prefix='content/'+page.section+'/';
  if(!parent||!page.id.startsWith(prefix))continue;
  for(const name of page.id.slice(prefix.length).split('/').slice(0,-1)){
   prefix+=name+'/';
   const id='folder:'+prefix;
   let folder=navNodes.get(id);
   if(!folder){
    const role=documentRole(prefix,config.documents);
    folder=add('folder',id,role.displayTitle||name.replace(/^\d+-/,''),parent);
    folder.prefixRule=role.nav;
    folder.order=role.order;
   }
   parent=folder;
  }
  const role=page.presentation||documentRole(page.id,config.documents);
  const node=add('document',page.id,role.displayTitle||page.title,parent,page.id);
  node.prefixRule=role.nav;
  node.order=role.order??0;
 }
 // Match the original tie order before applying explicit course parentage.
 for(const node of navNodes.values()){
  node.children.sort((a,b)=>a.kind===b.kind?natural.compare(a.id,b.id):a.kind==='document'?-1:1);
 }
 for(const page of pages){
  const child=pageNodes.get(page.id);
  const parent=page.presentation?.parent?pageNodes.get(page.presentation.parent):undefined;
  if(!child?.parent||!parent||child===parent)continue;
  child.parent.children=child.parent.children.filter(item=>item!==child);
  child.parent=parent;
  parent.children.push(child);
 }
 sections.forEach(section=>orderTree(section,0));
 const prefixes=prefixNavigation(sections);
 for(const [id,prefix] of prefixes){
  const page=docs.get(id);
  if(!page||id===config.home)continue;
  const title=prefixedTitle(page.presentation?.displayTitle||page.title,prefix);
  if(title!==page.title)docs.set(id,{...page,title});
 }
 // Flatten only after numbering. A promoted lesson is still a document.
 const roots=sections.flatMap((section,index)=>{
  if(!config.sections[index].showChildrenAtRoot)return [section];
  navNodes.delete(section.id);
  for(const child of section.children){
   child.parent=undefined;
   if(child.kind==='folder')child.icon=config.documents[child.id.slice('folder:'.length)]?.icon;
   orderTree(child,0);
  }
  return section.children;
 });
 return {roots,docs,navNodes,pageNodes,count:pages.filter(p=>!p.sourceOnly).length};
}
