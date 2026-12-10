import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {renderWhenVisible} from '../src/deferred-render.ts';

const turn=()=>new Promise(resolve=>setTimeout(resolve,10));
function fixture(t){
 const original=globalThis.IntersectionObserver;let observer;
 const root={},container={isConnected:true,closest:()=>root};
 const items=Array.from({length:3},(_,id)=>({id,closest(){return this}}));
 globalThis.IntersectionObserver=class{
  constructor(callback,options){this.callback=callback;this.options=options;this.observed=new Set();observer=this}
  observe(item){this.observed.add(item)}
  unobserve(item){this.observed.delete(item)}
  disconnect(){this.observed.clear();this.disconnected=true}
  enter(...targets){this.callback(targets.map(target=>({target,isIntersecting:true})))}
 };
 t.after(()=>{globalThis.IntersectionObserver=original});
 return {container,items,root,get observer(){return observer}};
}

test('屏外图表不渲染；进入视野后逐项渲染且相同图表只执行一次',async t=>{
 const f=fixture(t),calls=[];let release;
 const dispose=renderWhenVisible(f.container,f.items,async item=>{calls.push(item.id);if(item.id===0)await new Promise(resolve=>{release=resolve})});
 await turn();assert.deepEqual(calls,[]);
 assert.equal(f.observer.options.root,f.root);assert.equal(f.observer.options.rootMargin,'320px 0px');
 f.observer.enter(f.items[0],f.items[1]);await turn();assert.deepEqual(calls,[0]);
 release();await turn();assert.deepEqual(calls,[0,1]);
 f.observer.enter(f.items[0]);await turn();assert.deepEqual(calls,[0,1]);
 dispose();assert.equal(f.observer.disconnected,true);
});

test('切换页面取消排队，并让尚未返回的异步渲染失效',async t=>{
 const f=fixture(t),calls=[];let release,stillCurrent;
 const dispose=renderWhenVisible(f.container,f.items,async(item,isCurrent)=>{calls.push(item.id);await new Promise(resolve=>{release=resolve});stillCurrent=isCurrent()});
 f.observer.enter(...f.items);await turn();dispose();release();await turn();
 assert.deepEqual(calls,[0]);assert.equal(stillCurrent,false);
});

test('进入视野后立即离开页面，不开始任何排队工作',async t=>{
 const f=fixture(t),calls=[];
 const dispose=renderWhenVisible(f.container,f.items,async item=>{calls.push(item.id)});
 f.observer.enter(...f.items);dispose();await turn();assert.deepEqual(calls,[]);
});

test('无 IntersectionObserver 时逐项回退，仍先让出主线程',async t=>{
 const f=fixture(t);delete globalThis.IntersectionObserver;const calls=[];
 const dispose=renderWhenVisible(f.container,f.items,async item=>{calls.push(item.id)});
 assert.deepEqual(calls,[]);
 for(let i=0;i<100&&calls.length<f.items.length;i++)await turn();
 assert.deepEqual(calls,[0,1,2]);dispose();
});

test('未渲染图表打印时保留源码，不打印加载占位或空白',async()=>{
 const css=await fs.readFile(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(css,/@media print\s*\{\s*\.diagram-frame\[data-diagram-state="pending"\]::after\s*\{\s*display: none;/);
 assert.match(css,/\.diagram-frame\[data-diagram-state="pending"\] pre\[hidden\]\s*\{\s*display: block !important;/);
});
