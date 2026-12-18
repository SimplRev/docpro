export function bookmarkRoute(hash:string,home:string,docs:ReadonlyMap<string,unknown>,aliases?:Record<string,string>){
 let id='',anchor='';
 if(hash.startsWith('#doc=')){
  const params=new URLSearchParams(hash.slice(1));
  id=params.get('doc')||home;
  anchor=params.get('anchor')||'';
 }else{
  const parts=hash.slice(2).split('/');
  try{id=decodeURIComponent(parts[0]||'');anchor=decodeURIComponent(parts.slice(1).join('/'))}catch{}
 }
 if(id&&!docs.has(id)&&aliases&&Object.hasOwn(aliases,id))id=aliases[id];
 return {id:docs.has(id)?id:home,anchor};
}

export function initialOffset(id:string,anchor:string,state:{doc?:string;scroll?:number}){
 return !anchor&&state.doc===id?state.scroll:undefined;
}

// History traversal respects a later manual scroll, unlike a fresh bookmark load.
export function historyOffset(id:string,anchor:string,state?:{doc?:string;scroll?:number;selectedAnchor?:string}){
 return state?.doc===id&&(!anchor||state.selectedAnchor!==anchor)?state.scroll:undefined;
}
