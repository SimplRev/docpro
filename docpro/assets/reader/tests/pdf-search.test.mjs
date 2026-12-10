import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildPdfSearch, extractPdfText, pdfPageText} from '../scripts/pdf-search.mjs';
import {liveSearch} from '../scripts/live-content.mjs';

const work = fileURLToPath(new URL('../.validation/', import.meta.url));

// Tiny valid text-layer PDF: no network fixture, external renderer or system command.
function pdfFixture(texts) {
  const objects = [null, '<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (const text of texts) {
    const pageId = objects.length, streamId = pageId + 1;
    kids.push(`${pageId} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`);
    const content = `BT /F1 12 Tf 72 720 Td (${text.replace(/[\\()]/g, '\\$&')}) Tj ET`;
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  }
  objects[2] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`;
  let source = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 1; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(source));
    source += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(source);
  source += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  source += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return source + `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

async function fixture(t) {
  await fs.mkdir(work, {recursive:true});
  const directory = await fs.mkdtemp(path.join(work, 'pdf-search-'));
  t.after(() => fs.rm(directory, {recursive:true, force:true}));
  return {directory, file:path.join(directory, 'example.pdf'), cacheDir:path.join(directory, 'cache')};
}

test('PDF 文本保留英文分词和行边界，合并拆开的中文词', () => {
  assert.equal(pdfPageText([{str:'Hello'}, {str:'world', hasEOL:true}, {str:'弱'}, {str:'标注'}, {type:'beginMarkedContent'}]), 'Hello world\n弱标注');
});

test('真实 PDF 按页提取，第二次按内容哈希命中缓存，修改同一路径后重提取', async t => {
  const {file, cacheDir} = await fixture(t);
  await fs.writeFile(file, pdfFixture(['Original page one', 'Searchable page two']));
  const first = await extractPdfText(file, {cacheDir});
  assert.equal(first.cached, false);
  assert.deepEqual(first.pages, [{page:1,text:'Original page one'}, {page:2,text:'Searchable page two'}]);
  const cacheFile = path.join(cacheDir, first.hash + '.json');
  const before = await fs.stat(cacheFile);
  const second = await extractPdfText(file, {cacheDir});
  assert.equal(second.cached, true);
  assert.equal((await fs.stat(cacheFile)).mtimeMs, before.mtimeMs);
  assert.deepEqual(second.pages, first.pages);
  await fs.writeFile(file, pdfFixture(['Updated content']));
  const third = await extractPdfText(file, {cacheDir});
  assert.equal(third.cached, false);
  assert.notEqual(third.hash, first.hash);
  assert.match(third.text, /Updated content/);
});

test('实时搜索复用未变 PDF，更新生成页和已变 PDF，移除已删除附件', async t => {
  const {file, cacheDir} = await fixture(t);
  await fs.writeFile(file, pdfFixture(['Original searchable PDF']));
  const request = {pages:[{id:'home',generated:true}], generated:{home:'# 原目录'},
    files:{'example.pdf':file}, assets:{'example.pdf':{mime:'application/pdf'}}, state:{'example.pdf':'v1'}, cacheDir};
  const first = await liveSearch(request);
  const previous = {state:request.state, generated:request.generated, entries:first};
  // A missing path proves the unchanged PDF branch does not reread or rehash it.
  const reused = await liveSearch({...request, files:{'example.pdf':file+'.not-read'}, previous});
  assert.deepEqual(reused, first);
  await fs.writeFile(file, pdfFixture(['Updated searchable PDF']));
  const changed = await liveSearch({...request, generated:{home:'# 新目录'}, state:{'example.pdf':'v2'}, previous});
  assert.equal(changed[0].text, '新目录');
  assert.match(changed.find(entry=>entry.assetId)?.text, /Updated searchable PDF/);
  assert.equal((await liveSearch({...request,files:{},assets:{},previous})).length,1);
});

test('破损或旧版本缓存会从原 PDF 重建', async t => {
  const {file, cacheDir} = await fixture(t);
  await fs.writeFile(file, pdfFixture(['Cache recovery']));
  const first = await extractPdfText(file, {cacheDir});
  const cacheFile = path.join(cacheDir, first.hash + '.json');
  await fs.writeFile(cacheFile, 'broken json');
  assert.equal((await extractPdfText(file, {cacheDir})).cached, false);
  const cached = JSON.parse(await fs.readFile(cacheFile, 'utf8'));
  await fs.writeFile(cacheFile, JSON.stringify({...cached, version:'old-parser'}));
  assert.equal((await extractPdfText(file, {cacheDir})).cached, false);
  await fs.writeFile(cacheFile, JSON.stringify({...cached, pages:[null]}));
  assert.equal((await extractPdfText(file, {cacheDir})).cached, false);
});

test('搜索记录指回原 PDF 页码；坏 PDF 和扫描件不阻断其他附件', async t => {
  const {directory, file, cacheDir} = await fixture(t);
  const bad = path.join(directory, 'bad.pdf'), blank = path.join(directory, 'blank.PDF');
  await fs.writeFile(file, pdfFixture(['Searchable content', '']));
  await fs.writeFile(bad, 'not a PDF');
  await fs.writeFile(blank, pdfFixture(['']));
  const result = await buildPdfSearch(new Map([
    ['content/assets/论文.pdf',file], ['content/assets/bad.pdf',bad], ['content/assets/blank.PDF',blank],
    ['content/ignored.md',path.join(directory, 'missing.md')],
  ]), {cacheDir});
  assert.deepEqual(result.entries, [{id:'pdf:content/assets/论文.pdf:1', assetId:'content/assets/论文.pdf', page:1, text:'Searchable content', title:'论文'}]);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /索引失败/);
  assert.match(result.warnings[1], /扫描件/);
  assert.deepEqual(result.stats, {pdfs:3, extracted:2, cached:0, pages:1, failed:1});
  assert.equal((await fs.readFile(bad, 'utf8')), 'not a PDF');
});
