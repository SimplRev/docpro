import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {empty,changeFilteredBranches,treeScrollPosition,initial,toggle,filters,matches,nextFilter,filterTree,makeEdit,applyEdit,inverse,offlineKeys} from '../src/document-labels.ts';

test('title bar has just two status buttons and three colors, default remains a filter',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const bar=html.slice(html.indexOf('id="document-labels"'),html.lastIndexOf('<button',html.indexOf('id="more-actions"')));
 assert.deepEqual([...bar.matchAll(/data-label="([^"]+)"/g)].map(m=>m[1]),['read','star','orange','green','blue']);
 assert.equal(bar.match(/<button /g)?.length,5);
 assert.deepEqual(filters,['all','default','read','star','orange','green','blue']);
});
test('clearing both switches in either order keeps the color and restores default',()=>{
 for(const color of ['','orange','green','blue'])for(const first of ['read','star']){
  const second=first==='read'?'star':'read';
  const both=toggle(toggle({...empty,color},first),second);
  const one=toggle(both,first),none=toggle(one,second);
  assert.equal(matches(one,second),true);
  assert.equal(matches(one,'default'),false);
  assert.equal(matches(none,'default'),true);
  assert.equal(none.color,color);
 }
});
test('four statuses by four colors, independent toggles',()=>{
 for(const read of [false,true])for(const star of [false,true])for(const color of ['','orange','green','blue']){
  const mark={...empty,read,star,color};
  assert.deepEqual(filters.filter(name=>matches(mark,name)),
   ['all',!read&&!star&&'default',read&&'read',star&&'star',color].filter(Boolean));
  for(const key of ['read','star']){
   const next=toggle(mark,key);
   assert.deepEqual(next,{...mark,[key]:!mark[key],rev:next.rev});
  }
  for(const key of ['orange','green','blue']){
   const next=toggle(mark,key);
   assert.deepEqual(next,{...mark,color:key===color?'':key,rev:next.rev});
  }
 }
});
test('skip empty slots using all pages, including collapsed descendants',()=>{
 const state=initial(),ids=['a/x','b/x','c/x'];
 assert.equal(nextFilter([],state),'all');
 state.marks['b/x']={...empty,read:true,star:true,color:'blue'};
 state.marks['c/x']={...empty,color:'green'};
 for(const name of ['default','read','star','green','blue','all']){
  assert.equal(nextFilter(ids,state),name);
  state.filter.name=name;
 }
 const leaf=pageId=>({id:pageId,kind:'document',pageId,children:[]});
 const tree=[{kind:'folder',id:'none',children:[]},{kind:'folder',id:'group',children:[
  {...leaf('a/x'),children:[leaf('b/x')]},leaf('c/x')]}];
 const visible=filterTree(tree,new Set(['b/x','c/x']));
 assert.equal(visible.length,1);
 assert.deepEqual(visible[0].children.map(n=>n.pageId),[undefined,'c/x']);
 assert.equal(visible[0].children[0].kind,'folder');
 assert.equal(visible[0].children[0].children[0].pageId,'b/x');
 assert.deepEqual(filterTree(tree,new Set()),[]);
 assert.equal(tree[1].children[0].kind,'document');
});
test('last match and active filter revert together, no-op and intervening writes are safe',()=>{
 let state=initial(),ids=['a','b'];
 assert.equal(makeEdit(state,ids,{filter:'all'}),undefined);
 const step=choice=>{const e=makeEdit(state,ids,choice);state=applyEdit(state,e);return e};
 step({doc:'a',label:'star'});step({filter:'star'});
 const remove=step({doc:'a',label:'star'});assert.equal(state.filter.name,'all');
 step({doc:'b',label:'blue'});
 state=applyEdit(state,inverse(remove));assert.equal(state.marks.a.star,true);
 assert.equal(state.filter.name,'star');assert.equal(state.marks.b.color,'blue');
 state=applyEdit(state,remove);step({doc:'a',label:'read'});
 assert.equal(applyEdit(state,inverse(remove)),undefined);
});
test('stable identities prevail over same basename and repeated or missing titles',()=>{
 const payload={config:{documents:{'a/x':{id:'fixed'}}}};
 const keys=offlineKeys(payload,['a/x','b/x']);
 assert.deepEqual([...keys.values()],['id:fixed','path:b/x']);
 payload.config.documents['b/x']={id:'fixed'};
 assert.throws(()=>offlineKeys(payload,['a/x','b/x']));
});

test('native history cursor traverses several entries, reload and branch without full shelf snapshots',async()=>{
 const {labelHistory}=await import('../src/label-history.ts');
 const session=new Map();
 globalThis.sessionStorage={setItem:(k,v)=>session.set(k,v),getItem:k=>session.get(k)};
 try{
  const trail=labelHistory('test:');
  const ids=['a','b'];let state=initial();
  for(const choice of [{doc:'a',label:'star'},{doc:'b',label:'blue'},{filter:'star'}]){
   const edit=makeEdit(state,ids,choice);state=applyEdit(state,edit);trail.advance(edit);
  }
  const cursor=trail.current,restored=labelHistory('test:',cursor);
  for(const edit of restored.traverse(undefined))state=applyEdit(state,edit);
  assert.deepEqual(state.marks.a,empty);assert.deepEqual(state.marks.b,empty);assert.equal(state.filter.name,'all');
  for(const edit of restored.traverse(cursor))state=applyEdit(state,edit);
  assert.equal(state.marks.b.color,'blue');assert.equal(state.filter.name,'star');
  assert.deepEqual(restored.traverse(cursor),[]);
  for(const edit of restored.traverse(undefined))state=applyEdit(state,edit);
  restored.advance(makeEdit(state,ids,{doc:'b',label:'read'}));assert.equal(restored.current.depth,1);
 }finally{delete globalThis.sessionStorage}
});

test('filtered branch actions preserve hidden choices as the matches change',()=>{
 const leaf=id=>({id,kind:'document',pageId:id,children:[]});
 const root=(id,children)=>({id,kind:'folder',children});
 const roots=[root('a',[root('a/b',[leaf('a/b/1')])]),root('c',[leaf('c/2')])];
 const open=new Set(['c','a/b']);
 const visible=filterTree(roots,new Set(['a/b/1']));
 assert.deepEqual([...open],['c','a/b']);
 changeFilteredBranches('expand',visible,open);
 assert.deepEqual([...open].sort(),['a','a/b','c']);
 changeFilteredBranches('collapse',visible,open);
 assert.deepEqual([...open],['c']);
});
test('a shorter result clamps the visible offset without losing it or overriding a manual scroll',()=>{
 const scroll=treeScrollPosition();let max=1000,top=183;
 const pane={get scrollTop(){return top},set scrollTop(v){top=Math.min(v,max)}};
 for(const size of [480,0,85,880]){
  max=size;scroll.restore(pane,scroll.read(pane.scrollTop));
  assert.equal(pane.scrollTop,Math.min(size,183));
  assert.equal(scroll.read(pane.scrollTop),183);
 }
 max=120;scroll.restore(pane,183);
 pane.scrollTop=79;assert.equal(scroll.read(pane.scrollTop),79);
 max=800;scroll.restore(pane,scroll.read(pane.scrollTop));assert.equal(pane.scrollTop,79);
});
test('cycling only filters rows, never unfolds paths or restores an earlier tree snapshot',()=>{
 const src=readFileSync(new URL('../src/main.ts',import.meta.url),'utf8');
 const select=src.slice(src.indexOf('function step('),src.indexOf('labelGroup.onclick'));
 assert.match(select,/step\(renderNav,edit\)/);
 assert.doesNotMatch(select,/expanded\.|restoreTree\(|pendingNav=0|\.focus\(|setPanel\(/);
});

test('one document reset covers every nonempty combination, all filters, reversal and no-ops',()=>{
 const ids=['one','other'];
 for(const read of [false,true])for(const star of [false,true])for(const color of ['','orange','green','blue'])for(const name of filters){
  const state=initial(),mark={read,star,color,rev:'a'};
  state.marks.one=mark;state.marks.other={...empty,rev:'b'};
  state.filter={name,rev:'c'};
  const edit=makeEdit(state,ids,{doc:'one',reset:true});
  if(!read&&!star&&!color){assert.equal(edit,undefined);continue}
  const after=applyEdit(state,edit);
  assert.deepEqual(after.marks.one,{...empty,rev:edit.mark.after.rev});
  assert.notEqual(after.marks.one.rev,'a');
  assert.equal(after.filter.name,['all','default'].includes(name)?name:'all');
  assert.equal(after.marks.other,state.marks.other);
  assert.deepEqual(applyEdit(after,inverse(edit)),state);
  assert.equal(makeEdit(after,ids,{doc:'one',reset:true}),undefined);
  assert.equal(makeEdit(state,ids,{doc:'unknown',reset:true}),undefined);
 }
});

test('reset guards the selected version and last match in both directions',()=>{
 const ids=['one','two'],state=initial();
 state.marks.one={...empty,star:true,rev:'a'};state.filter={name:'star',rev:'b'};
 const last=makeEdit(state,ids,{doc:'one',reset:true});
 state.marks.two={...empty,star:true,rev:'c'};
 assert.equal(applyEdit(state,last),undefined);
 const multi=makeEdit(state,ids,{doc:'one',reset:true});
 assert.equal(multi.filter,undefined);
 assert.equal(applyEdit(state,multi).filter.name,'star');
 assert.equal(applyEdit({...state,filter:{name:'read',rev:'new'}},multi),undefined);
 delete state.marks.two;
 assert.equal(applyEdit(state,multi),undefined);
 state.marks.one={...state.marks.one,rev:'new'};
 assert.equal(applyEdit(state,last),undefined);
});
