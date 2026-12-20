import type {NavNode} from './document-tree';
import type {Page,Payload} from './types';

export const filters=['all','default','read','star','orange','green','blue'] as const;
export type Filter=typeof filters[number];
export type Label=Exclude<Filter,'all'|'default'>;
export const names:Record<Filter,string>={all:'全部',default:'默认',read:'已阅',star:'收藏',orange:'橙',green:'绿',blue:'蓝'};
export interface Mark {read:boolean;star:boolean;color:''|'orange'|'green'|'blue';rev:string}
interface Selection {name:Filter;rev:string}
export interface Labels {marks:Record<string,Mark>;filter:Selection}
export const empty:Mark={read:false,star:false,color:'',rev:''};
export const initial=():Labels=>({marks:{},filter:{name:'all',rev:''}});
export const revision=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
export const markOf=(state:Labels,id:string)=>Object.hasOwn(state.marks,id)?state.marks[id]:empty;

export function matches(mark:Mark,filter:Filter){
 switch(filter){
  case 'all':return true;
  case 'default':return !mark.read&&!mark.star;
  case 'read':case 'star':return mark[filter];
  default:return mark.color===filter;
 }
}
export function toggle(mark:Mark,label:Label):Mark{
 const next={...mark};
 switch(label){
  case 'read':case 'star':next[label]=!mark[label];break;
  default:next.color=mark.color===label?'':label;
 }
 next.rev=revision();return next;
}
export function nextFilter(ids:readonly string[],state:Labels):Filter{
 const start=filters.indexOf(state.filter.name);
 return filters.slice(start+1).find(name=>ids.some(id=>matches(markOf(state,id),name)))||'all';
}
export function filterTree(roots:readonly NavNode[],selected:ReadonlySet<string>):NavNode[]{
 function visit(node:NavNode):NavNode[]{
  const children=node.children.flatMap(visit);
  if(node.kind==='document'&&node.pageId&&selected.has(node.pageId))return [{...node,children}];
  // An unmatched parent document is only a disclosure button in this view.
  return children.length?[{...node,kind:'folder',pageId:undefined,children}]:[];
 }
 return roots.flatMap(visit);
}
export function visibleTree(roots:NavNode[],docs:Map<string,Page>,pageNodes:Map<string,NavNode>,selected:Set<string>){
 // Real project home and published sources can be marked but have no ordinary tree row.
 const extra:NavNode[]=[];
 for(const id of selected)if(!pageNodes.has(id))extra.push({
  id,kind:'document',pageId:id,children:[],depth:0,order:0,title:docs.get(id)!.title
 });
 return [...extra,...filterTree(roots,selected)];
}

// A filtered bulk action must leave branches absent from this view alone.
export function changeFilteredBranches(action:'expand'|'collapse',roots:readonly NavNode[],expanded:Set<string>){
 for(const node of roots){
  if(!node.children.length)continue;
  if(action==='expand')expanded.add(node.id);else expanded.delete(node.id);
  changeFilteredBranches(action,node.children,expanded);
 }
}

// The browser clamps scrollTop when a shorter tree cannot show the last offset.
// Remember that offset until a different scroll position is chosen.
export function treeScrollPosition(){
 let clipped:{actual:number;wanted:number}|undefined;
 return {
  read(top:number){
   if(clipped?.actual!==top)clipped=undefined;
   return clipped?.wanted??top;
  },
  restore(nav:Pick<HTMLElement,'scrollTop'>,top:number){
   nav.scrollTop=top;
   clipped=nav.scrollTop<top?{actual:nav.scrollTop,wanted:top}:undefined;
  }
 };
}

interface Delta<T>{before:T;after:T}
export interface Edit {doc?:string;mark?:Delta<Mark>;filter?:Delta<Selection>;resetFilter?:string}
export function marked(mark:Mark){return Boolean(mark.read||mark.star||mark.color)}
export function makeEdit(state:Labels,ids:readonly string[],choice:{filter:Filter}|{doc:string;label:Label}|{doc:string;reset:true}):Edit|undefined{
 const edit:Edit={};
 let name=state.filter.name;
 if('doc' in choice){
  if(!ids.includes(choice.doc))return;
  const before=markOf(state,choice.doc);
  if('reset' in choice){
   if(!marked(before))return;
   edit.resetFilter=state.filter.rev;
  }
  const after='reset' in choice?{...empty,rev:revision()}:toggle(before,choice.label);
  edit.doc=choice.doc;edit.mark={before,after};
  if(!ids.some(id=>matches(id===choice.doc?after:markOf(state,id),name)))name='all';
 }else name=choice.filter;
 if(name!==state.filter.name)edit.filter={before:state.filter,after:{name,rev:revision()}};
 return edit.mark||edit.filter?edit:undefined;
}
function reverse<T>(pair:Delta<T>):Delta<T>{return {before:pair.after,after:pair.before}}
export function inverse(edit:Edit):Edit{
 return {doc:edit.doc,mark:edit.mark&&reverse(edit.mark),filter:edit.filter&&reverse(edit.filter)};
}
export function applyEdit(state:Labels,edit:Edit):Labels|undefined{
 if(edit.mark&&markOf(state,edit.doc!).rev!==edit.mark.before.rev)return;
 if(edit.filter&&state.filter.rev!==edit.filter.before.rev)return;
 if(edit.resetFilter!==undefined){
  // Another tab may have changed the *other* matches without changing the filter.
  const {name,rev}=state.filter;
  const last=!matches(empty,name)&&!Object.entries(state.marks).some(([id,m])=>id!==edit.doc&&matches(m,name));
  if(rev!==edit.resetFilter||last!==Boolean(edit.filter))return;
 }
 return {marks:edit.mark?{...state.marks,[edit.doc!]:edit.mark.after}:state.marks,filter:edit.filter?.after||state.filter};
}

// Offline copies have no registry. Preserve the published page ID or configured
// stable role ID, without deriving an identity from text, order or progress.
export function offlineKeys(payload:Payload,ids:readonly string[]){
 const keys=new Map<string,string>();
 for(const id of ids){
  const uid=payload.config.documents[id]?.id;
  keys.set(id,typeof uid==='string'&&uid.trim()?'id:'+uid:'path:'+id);
 }
 if(new Set(keys.values()).size!==keys.size)throw Error('文档标识重复');
 return keys;
}
