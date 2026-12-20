import {inverse,revision,type Edit} from './document-labels.ts';

interface Cursor {key:string;depth:number;previous:string;edit:Edit}

// Keep one delta per edit, independent of the number of documents. A browser
// jump can cross several entries, including entries that only moved the view.
export function labelHistory(scope:string,start?:Cursor){
 const cache=new Map<string,Cursor>();
 let cursor=start;
 function lookup(key:string):Cursor|undefined{
  if(!key)return;
  if(cache.has(key))return cache.get(key);
  try{return JSON.parse(sessionStorage.getItem(scope+key)||'null')||undefined}catch{return}
 }
 function remember(node?:Cursor){
  if(!node)return;
  cache.set(node.key,node);
  try{sessionStorage.setItem(scope+node.key,JSON.stringify(node))}catch{}
 }
 remember(cursor);
 return {
  get current(){return cursor},
  advance(edit:Edit){
   cursor={key:revision(),depth:(cursor?.depth||0)+1,previous:cursor?.key||'',edit};
   remember(cursor);
  },
  traverse(target?:Cursor){
   const back:Edit[]=[],forward:Edit[]=[];
   let from=cursor,to=target;
   while(from?.key!==to?.key){
    if(from&&from.depth>=(to?.depth||0)){
     back.push(inverse(from.edit));from=lookup(from.previous);
    }else if(to){
     forward.push(to.edit);to=lookup(to.previous);
    }
   }
   cursor=target;remember(cursor);
   return [...back,...forward.reverse()];
  }
 };
}
