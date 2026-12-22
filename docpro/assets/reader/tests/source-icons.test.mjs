import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {root} from '../scripts/content.mjs';
import {plainDocuments} from '../scripts/plain-documents.mjs';
import {buildDocumentTree} from '../src/document-tree.ts';
import {renderDocumentTree} from '../src/document-tree-view.ts';
test('source icons follow project identity and the opening source, never comments',async()=>{
 await fs.mkdir(path.join(root,'tmp'),{recursive:true});
 const dir=await fs.mkdtemp(path.join(root,'tmp/icons-'));
 try{
  const put=(name,s)=>fs.writeFile(path.join(dir,name),s);
  const scan=async(id='sample')=>{
   const {config,docs}=await plainDocuments(dir,{id,metadataOnly:true});
   const {roots}=buildDocumentTree(config,docs);
   return renderDocumentTree(roots,new Set());
  };
  const source=kind=>'# 视频\n\n> [原帖](https://www.douyin.com/'+kind+'/7710000000000000000)\n';
  await put('截图.md',source('video')+'![图](shot.jpg)');
  assert.doesNotMatch(await scan(),/data-media/);
  await fs.mkdir(path.join(dir,'src'));
  await put('src/docpro-icons.json',JSON.stringify({project:'sample',icons:'douyin-source'}));
  assert.doesNotMatch(await scan('other'),/data-media/);
  assert.match(await scan(),/data-media="video"/);
  await put('无题.md',source('video').split('\n').slice(2).join('\n'));
  await put('图片.md',source('note')+'## 评论\n'+source('video'));
  await put('文章.md',source('article'));
  await put('文字.md','# 视频\n\n普通文字\n'+source('video'));
  const html=await scan();
  assert.equal(html.match(/data-media="image"/g).length,3);
  assert.equal(html.match(/data-media="video"/g).length,2);
  assert.match(html,/aria-label="视频笔记"/);
 }finally{await fs.rm(dir,{recursive:true,force:true})}
});

test('原帖配文按文档处理一次，不依赖站内链接数量',async()=>{
 const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
 const mounted=source.split('mountedDoc=id;')[1]?.split('prepareHeadings(doc);')[0];
 assert.ok(mounted);
 const render=new vm.Script(stripTypeScriptTypes(mounted));
 for(const links of [0,1,3]){
  const title='原题',caption=title+'  配文',heading={textContent:title,style:{}};
  let passes=0;
  const code={textContent:caption,style:{},replaceChildren(prefix,rest){
   passes++;
   assert.equal(prefix.hidden,true);
   assert.equal(prefix.textContent+rest,caption);
   assert.equal(rest,'  配文');
  }};
  const body={
   querySelector:selector=>selector.includes('h1')?heading:code,
   querySelectorAll:()=>Array.from({length:links},()=>({getAttribute:()=>'#/next'})),
  };
  render.runInNewContext({body,article:{querySelectorAll:()=>[]},document:{createElement:()=>({})},
   id:'note',home:'home',rawDocument:true,positions:{},pageNodes:new Map([['note',{mediaIcon:'video'}]]),
   markdown:'# 原题\n\n> [抖音原帖](https://www.douyin.com/video/7710000000000000000)\n\n```text vinote-caption\n'+caption+'\n```'});
  assert.equal(passes,1,'站内链接数 '+links);
  assert.equal(heading.style.whiteSpace,'pre-wrap');
 }
});
