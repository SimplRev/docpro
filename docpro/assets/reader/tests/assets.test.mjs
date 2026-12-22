import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssetLoader} from '../src/assets.ts';

test('原字节附件只返回资源地址，HTTP与file入口均不预读或创建Blob',async()=>{
 const originals={document:globalThis.document,fetch:globalThis.fetch,createObjectURL:URL.createObjectURL};
 const url='assets/'+'b'.repeat(64)+'.mp4';
 globalThis.fetch=()=>{throw Error('不应预读附件')};
 URL.createObjectURL=()=>{throw Error('不应生成Blob副本')};
 try{
  for(const baseURI of ['http://127.0.0.1:8765/p/example/','file:///synthetic/dist/index.html']){
   globalThis.document={baseURI,createElement:()=>{throw Error('新包不应请求附件脚本')}};
   const load=createAssetLoader({assets:{'影片.mp4':{mime:'video/mp4',url,bytes:1024},bad:{mime:'video/mp4',url:'../movie.mp4'}}});
   assert.equal(await load('影片.mp4'),new URL(url,baseURI).href);
   assert.equal(await load('missing'),undefined);
   await assert.rejects(load('bad'),/路径无效/);
  }
 }finally{
  globalThis.fetch=originals.fetch;URL.createObjectURL=originals.createObjectURL;
  if(originals.document===undefined)delete globalThis.document;else globalThis.document=originals.document;
 }
});

test('附件按请求加载、并发去重，file入口可用；失败后可重试',async()=>{
 const src='asset-chunks/'+'a'.repeat(64)+'.js',content='synthetic content',urls=[];
 const originals={window:globalThis.window,document:globalThis.document};
 let requests=0,removals=0,fail=false;
 globalThis.window={};
 globalThis.document={baseURI:'file:///synthetic/dist/index.html',createElement:()=>({remove(){removals++}}),head:{append(script){
  requests++;assert.equal(script.src,'file:///synthetic/dist/'+src);
  queueMicrotask(()=>{
   if(fail){fail=false;script.onerror();return}
   window.DOCPRO_ASSETS??={};window.DOCPRO_ASSETS[src]={data:btoa(content)};script.onload();
  });
 }}};
 try{
  const payload={assets:{'fixture.txt':{mime:'text/plain',src}}};
  const load=createAssetLoader(payload);
  assert.equal(requests,0,'构造加载器不能触发附件请求');
  assert.equal(await load('missing'),undefined);
  const [first,second]=await Promise.all([load('fixture.txt'),load('fixture.txt')]);urls.push(first);
  assert.equal(first,second);assert.equal(requests,1);assert.equal(removals,1);
  assert.equal(await(await fetch(first)).text(),content);
  assert.equal(window.DOCPRO_ASSETS[src],undefined,'释放脚本中临时base64副本');
  assert.equal(await load('fixture.txt'),first);assert.equal(requests,1);
  fail=true;const retry=createAssetLoader(payload);
  await assert.rejects(retry('fixture.txt'),/加载失败/);
  urls.push(await retry('fixture.txt'));assert.equal(requests,3);
  const invalid=createAssetLoader({assets:{bad:{mime:'text/plain',src:'../secret.js'}}});
  await assert.rejects(invalid('bad'),/路径无效/);assert.equal(requests,3);
 }finally{
  urls.forEach(url=>URL.revokeObjectURL(url));
  if(originals.window===undefined)delete globalThis.window;else globalThis.window=originals.window;
  if(originals.document===undefined)delete globalThis.document;else globalThis.document=originals.document;
 }
});

test('离线附件原名保留在摘要下，拒绝路径穿越、伪装网址和不可移植文件名',async()=>{
 const {assetFilename,binaryAssetPath}=await import('../scripts/binary-assets.mjs');
 const a='1'.repeat(64),b='2'.repeat(64);
 for(const hash of [a,b]){
  assert.equal(assetFilename(hash,'docs/表 一.csv',true),hash+'/表 一.csv');
  assert.equal(assetFilename(hash,'示例.txt',true),hash+'/示例.txt');
  assert.equal(assetFilename(hash,'示例.txt'),hash+'.txt');
  assert.equal(assetFilename(hash,'图片.jpg',true),hash+'.jpg');
  assert.equal(assetFilename(hash,'CON.txt',true),hash+'.txt');
  assert.ok(binaryAssetPath.test('assets/'+hash+'/表 一.csv'));
  for(const name of ['../a.txt','a/b.txt','a%2fb.txt','a?.txt','a#b.txt','.hidden.txt','a.js','a\\b.txt'])
   assert.ok(!binaryAssetPath.test('assets/'+hash+'/'+name));
 }
});

test('随书 TXT 可单独保存，缺失不回落到外部地址',async()=>{
 const {portableName}=await import('../src/assets.ts');
 const body=Buffer.from('内容\r\n'),asset={url:'assets/'+'b'.repeat(64)+'/通知.txt',saveData:body.toString('base64'),bytes:body.length};
 const load=createAssetLoader({assets:{'通知.txt':asset,'旧.txt':{url:asset.url}}});
 const url=await load('通知.txt',true);
 try{assert.deepEqual(Buffer.from(await(await fetch(url)).arrayBuffer()),body)}finally{URL.revokeObjectURL(url)}
 await assert.rejects(load('旧.txt',true));
 assert.equal(portableName('甲','资料/通知.txt'),'甲-通知.txt');
 assert.notEqual(portableName('甲','通知.txt'),portableName('乙','通知.txt'));
});
