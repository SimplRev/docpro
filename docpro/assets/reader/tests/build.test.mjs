import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {root} from '../scripts/content.mjs';
import {readBundle, verifyPublicFiles} from '../scripts/verify-build.mjs';

test('静态内容包无需密钥即可读取，保留正文、链接和转义字符', async () => {
  const workspace=path.resolve(root, '.docpro/work/reader-tests');
  await fs.mkdir(workspace,{recursive:true});
  const directory=await fs.mkdtemp(path.join(workspace,'plain-bundle-'));
  try {
    const filename=path.join(directory,'content.js');
    const payload={pages:[{id:'content/首页.md',markdown:'# 阅读\n<示例>'}],assets:{},aliases:{}};
    await fs.writeFile(filename,'window.DOCPRO_CONTENT='+JSON.stringify(payload).replaceAll('<','\\u003c')+';\n');
    assert.deepEqual(await readBundle(filename),payload);
    await fs.writeFile(filename,'window.DOCPRO_CONTENT=invalid;');
    await assert.rejects(readBundle(filename));
  } finally { await fs.rm(directory,{recursive:true,force:true}); }
});

test('静态成品只检查登记的文件路径', async () => {
  const workspace=path.resolve(root, '.docpro/work/reader-tests');
  await fs.mkdir(workspace,{recursive:true});
  const directory=await fs.mkdtemp(path.join(workspace,'public-boundary-'));
  try {
    const filename=path.join(directory,'index.html');
    await fs.writeFile(filename,'<!doctype html><title>阅读器</title>');
    assert.equal(await verifyPublicFiles(directory),1);
    await fs.writeFile(filename,'-----BEGIN OPENSSH PRIVATE KEY-----');
    assert.equal(await verifyPublicFiles(directory),1);
    await fs.writeFile(filename,'<title>阅读器</title>');
    await fs.mkdir(path.join(directory,'private'));
    await assert.rejects(verifyPublicFiles(directory));
    await fs.rmdir(path.join(directory,'private'));
    await fs.mkdir(path.join(directory,'brand'));
    await fs.writeFile(path.join(directory,'brand/.env'),'canary');
    await assert.rejects(verifyPublicFiles(directory,new Set(['index.html','brand/logo.svg'])));
    await fs.rm(path.join(directory,'brand'),{recursive:true});
    await fs.writeFile(path.join(directory,'正文.md'),'# 未封装的正文');
    await assert.rejects(verifyPublicFiles(directory));
  } finally { await fs.rm(directory,{recursive:true,force:true}); }
});
