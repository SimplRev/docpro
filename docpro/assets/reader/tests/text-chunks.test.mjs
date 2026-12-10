import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {root} from '../scripts/content.mjs';
import {readTextChunk} from '../scripts/verify-build.mjs';

test('正文与预制搜索分块保留UTF8字节和特殊字符，校验拒绝篡改及越界路径',async()=>{
 const temporary=path.join(root,'tmp');await fs.mkdir(temporary,{recursive:true});
 const directory=await fs.mkdtemp(path.join(temporary,'text-chunks-'));
 try{
  for(const [kind,value] of [['page-chunks','# 示例\n<test> & 文本'],['search-chunks',[{id:'fixture',text:'示例 文本'}]]]){
   const text=JSON.stringify(value),src=kind+'/'+crypto.createHash('sha256').update(text).digest('hex')+'.js';
   await fs.mkdir(path.join(directory,kind),{recursive:true});
   const filename=path.join(directory,src),chunk={src,bytes:Buffer.byteLength(typeof value==='string'?value:text)};
   const prefix='window.DOCPRO_TEXT??={};window.DOCPRO_TEXT['+JSON.stringify(src)+']=';
   await fs.writeFile(filename,prefix+text.replaceAll('<','\\u003c')+';\n');
   assert.deepEqual(await readTextChunk(chunk,kind,directory),value);
   await assert.rejects(readTextChunk({...chunk,bytes:0},kind,directory),/字节数/);
   await fs.writeFile(filename,prefix+JSON.stringify('changed')+';\n');
   await assert.rejects(readTextChunk(chunk,kind,directory),/校验值/);
  }
  await assert.rejects(readTextChunk({src:'../outside.js',bytes:1},'page-chunks',directory),/路径无效/);
 }finally{await fs.rm(directory,{recursive:true,force:true})}
});
