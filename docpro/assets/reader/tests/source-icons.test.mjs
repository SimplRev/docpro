import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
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
