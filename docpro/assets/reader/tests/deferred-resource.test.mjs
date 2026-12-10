import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const hooks=registerHooks({resolve(specifier,context,next){return next(specifier==='./deferred-render'&&context.parentURL?.endsWith('/src/deferred-resource.ts')?'./deferred-render.ts':specifier,context)}});
const {bindDeferredResources}=await import('../src/deferred-resource.ts');
hooks.deregister();
const until=async(condition)=>{for(let i=0;i<100;i++){if(condition())return;await new Promise(resolve=>setTimeout(resolve,5))}assert.fail('异步资源未在预期时间完成')};

function fixture(t,{anchors=[],images=[],media=[]}={}){
 const original={IntersectionObserver:globalThis.IntersectionObserver,window:globalThis.window,location:globalThis.location,document:globalThis.document};
 const observers=[],popups=[];
 globalThis.IntersectionObserver=class{constructor(callback){this.callback=callback;this.items=[];observers.push(this)}observe(item){this.items.push(item)}unobserve(){}disconnect(){this.disconnected=true}};
 globalThis.location={origin:'https://reader.invalid'};
 globalThis.window={open(){const popup={opener:{},location:{replace(url){popup.url=url}},close(){popup.closed=true}};popups.push(popup);return popup}};
 const element=(kind,href)=>({kind,attrs:new Map([[kind==='image'?'src':'href',href]]),dataset:{},childNodes:[],alt:'示例图',clicks:0,
  getAttribute(name){return this.attrs.get(name)??null},setAttribute(name,value){this.attrs.set(name,value)},removeAttribute(name){this.attrs.delete(name)},
  closest(){return null},click(){this.clicks++},append(...nodes){this.childNodes.push(...nodes)},replaceWith(other){this.replacement=other}});
 globalThis.document={createElement:()=>element('span','')};
 const links=anchors.map(href=>element('anchor',href)),pictures=images.map(href=>element('image',href));
 const players=media.map(spec=>{
  const player=element(spec.kind||'video','');player.attrs.delete('href');
  for(const key of ['src','poster','autoplay'])if(spec[key]!==undefined)player.attrs.set(key,spec[key]);
  const sources=(spec.sources||[]).map(src=>{const source=element('source','');source.attrs.delete('href');source.attrs.set('src',src);return source});
  return Object.assign(player,{sources,loads:0,pauses:0,load(){this.loads++},pause(){this.pauses++},querySelectorAll(selector){assert.equal(selector,'source[src]');return sources.filter(source=>source.attrs.has('src'))}});
 });
 const container={isConnected:true,closest(){return null},querySelectorAll(selector){
  if(selector==='a[href]')return links;if(selector==='img[src]')return pictures;if(selector==='video,audio')return players;throw Error('未覆盖选择器：'+selector);
 }};
 t.after(()=>{for(const [key,value] of Object.entries(original))if(value===undefined)delete globalThis[key];else globalThis[key]=value});
 return {container,links,pictures,players,observers,popups,visible(item){const observer=observers.find(observer=>observer.items.includes(item));assert.ok(observer,'元素未被观察');observer.callback([{target:item,isIntersecting:true}])}};
}
const click={button:0,preventDefault(){},stopPropagation(){}};

test('附件不预读，图片进入视口才加载；同步导航链接保持即时',async t=>{
 const f=fixture(t,{anchors:['doc','attachment'],images:['image']});let loads=0;
 const cleanup=bindDeferredResources(f.container,href=>href==='doc'?'#/doc':async()=>{loads++;return 'blob:'+href});
 assert.equal(loads,0);assert.equal(f.links[0].href,'#/doc');
 f.visible(f.pictures[0]);await until(()=>f.pictures[0].src==='blob:image');assert.equal(loads,1);
 f.links[1].onclick(click);await until(()=>f.popups[0]?.url==='blob:attachment');
 assert.equal(loads,2);assert.equal(f.popups[0].opener,null);assert.equal(f.links[1].onclick,null);cleanup();
});

test('下载附件在点击后加载并保留文件名，不打开空白窗口',async t=>{
 const f=fixture(t,{anchors:['bundle.zip']});let loads=0;
 const cleanup=bindDeferredResources(f.container,()=>async()=>{loads++;return 'blob:zip'},()=> 'bundle.zip');
 assert.equal(loads,0);f.links[0].onclick(click);await until(()=>f.links[0].clicks===1);
 assert.equal(loads,1);assert.equal(f.links[0].download,'bundle.zip');assert.equal(f.popups.length,0);cleanup();
});

test('切换文档取消屏外图片，并且已开始的异步结果不写回旧正文',async t=>{
 const f=fixture(t,{images:['first','second']});let finish,loads=0;
 const cleanup=bindDeferredResources(f.container,()=>()=>{loads++;return new Promise(resolve=>{finish=resolve})});
 f.visible(f.pictures[0]);await until(()=>loads===1);cleanup();finish('blob:late');
 await new Promise(resolve=>setTimeout(resolve,10));assert.equal(f.pictures[0].src,undefined);assert.equal(loads,1);assert.equal(f.observers[0].disconnected,true);
});

test('导航期间未完成的附件预览会关闭，不把旧资源打开到新文档',async t=>{
 const f=fixture(t,{anchors:['pdf']});let finish;
 const cleanup=bindDeferredResources(f.container,()=>()=>new Promise(resolve=>{finish=resolve}));
 f.links[0].onclick(click);cleanup();finish('blob:pdf');await until(()=>f.popups[0].closed);
 assert.equal(f.popups[0].url,undefined);
});

test('附件加载失败可以重试，不重复并发加载',async t=>{
 const f=fixture(t,{anchors:['pdf']});let loads=0;
 const cleanup=bindDeferredResources(f.container,()=>async()=>{if(++loads===1)throw new Error('network');return 'blob:pdf'});
 f.links[0].onclick(click);f.links[0].onclick(click);await until(()=>!f.links[0].attrs.has('aria-busy'));
 assert.equal(loads,1);assert.equal(f.links[0].dataset.assetState,'error');assert.equal(f.popups[0].closed,true);
 f.links[0].onclick(click);await until(()=>f.popups[1]?.url==='blob:pdf');assert.equal(loads,2);cleanup();
});

test('同源 HTTP 附件下载保留原始文件名，外部链接不强制下载',async t=>{
 const f=fixture(t,{anchors:['bundle.zip','external']});
 const cleanup=bindDeferredResources(f.container,href=>href==='external'?'https://external.invalid/file':async()=> 'https://reader.invalid/assets/sha.zip',()=> '原始附件.zip');
 f.links[0].onclick(click);await until(()=>f.links[0].clicks===1);
 assert.equal(f.links[0].href,'https://reader.invalid/assets/sha.zip');assert.equal(f.links[0].download,'原始附件.zip');assert.equal(f.popups.length,0);
 assert.equal(f.links[1].target,'_blank');assert.equal(f.links[1].download,undefined);cleanup();
});

test('原字节PDF首次与再次点击都在新标签预览，弹窗被阻止时重试也不覆盖阅读器',async t=>{
 const f=fixture(t,{anchors:['first.pdf','blocked.pdf']});
 const cleanup=bindDeferredResources(f.container,href=>async()=> 'https://reader.invalid/assets/'+href+'#page=19');
 f.links[0].onclick(click);await until(()=>f.links[0].onclick===null);
 assert.equal(f.popups[0].url,'https://reader.invalid/assets/first.pdf#page=19');
 assert.equal(f.links[0].target,'_blank');assert.equal(f.links[0].rel,'noopener noreferrer');
 globalThis.window.open=()=>null;
 f.links[1].onclick(click);await until(()=>f.links[1].onclick===null);
 assert.equal(f.links[1].href,'https://reader.invalid/assets/blocked.pdf#page=19');
 assert.equal(f.links[1].target,'_blank');assert.equal(f.links[1].rel,'noopener noreferrer');
 cleanup();
});

test('video src 与 poster 临近视口才映射，使用浏览器原生 URL 与 metadata 预载',async t=>{
 const f=fixture(t,{media:[{src:'clip.mp4',poster:'cover.jpg',autoplay:''}]});let calls=0;
 const cleanup=bindDeferredResources(f.container,href=>async()=>{calls++;return 'https://reader.invalid/assets/'+href});
 const media=f.players[0];assert.equal(calls,0);assert.equal(media.attrs.has('src'),false);assert.equal(media.attrs.has('poster'),false);
 assert.equal(media.autoplay,false);assert.equal(media.attrs.has('autoplay'),false);assert.equal(media.preload,'metadata');
 f.visible(media);await until(()=>media.loads===1);
 assert.equal(media.getAttribute('src'),'https://reader.invalid/assets/clip.mp4');assert.equal(media.getAttribute('poster'),'https://reader.invalid/assets/cover.jpg');
 assert.equal(calls,2);assert.equal(media.dataset.assetState,undefined);assert.equal(media.attrs.has('aria-busy'),false);
 cleanup();assert.equal(media.pauses,1);assert.equal(media.attrs.has('src'),false);
});

test('audio 和 video 的 source 子节点绑定后再执行 load，海报失败不阻断媒体',async t=>{
 const f=fixture(t,{media:[{kind:'audio',sources:['voice.mp3']},{kind:'video',sources:['movie.webm'],poster:'missing.jpg'}]});
 const cleanup=bindDeferredResources(f.container,href=>href==='missing.jpg'?async()=>{throw Error('missing')}:async()=> 'https://reader.invalid/assets/'+href);
 assert.equal(f.players[0].sources[0].attrs.has('src'),false);assert.equal(f.players[1].sources[0].attrs.has('src'),false);
 for(const media of f.players)f.visible(media);
 await until(()=>f.players.every(media=>media.loads===1));
 assert.equal(f.players[0].sources[0].getAttribute('src'),'https://reader.invalid/assets/voice.mp3');
 assert.equal(f.players[1].sources[0].getAttribute('src'),'https://reader.invalid/assets/movie.webm');assert.equal(f.players[1].dataset.assetState,undefined);cleanup();
});

test('切换文档取消媒体加载并拒绝迟到 URL 写回',async t=>{
 const f=fixture(t,{media:[{src:'first.mp4'},{src:'second.mp4'}]});let finish,calls=0;
 const cleanup=bindDeferredResources(f.container,()=>()=>{calls++;return new Promise(resolve=>{finish=resolve})});
 f.visible(f.players[0]);await until(()=>calls===1);cleanup();finish('https://reader.invalid/late.mp4');
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(calls,1);assert.equal(f.players[0].attrs.has('src'),false);assert.equal(f.players[1].attrs.has('src'),false);
 assert.equal(f.players[0].loads,1,'只有 cleanup 调用 load 取消原生请求');assert.ok(f.observers.every(observer=>observer.disconnected));
});
