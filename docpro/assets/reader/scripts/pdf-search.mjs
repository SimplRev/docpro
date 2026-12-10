import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import pdfjsPackage from 'pdfjs-dist/package.json' with {type:'json'};
import {fileDigest} from './binary-assets.mjs';

// Cache format changes when extraction/normalization changes, independently of PDF.js.
const cacheVersion = `docpro-pdf-1-pdfjs-${pdfjsPackage.version}`;
const pdfjsRoot = path.dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')));

export function pdfPageText(items) {
  return items.filter(item => typeof item.str === 'string')
    .map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('')
    .replace(/\u0000|\u00ad/g, '').replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
    // PDF text runs often split a Chinese word into individual glyphs.
    .replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '').trim();
}

function validCache(value, hash) {
  return value?.version === cacheVersion && value.hash === hash && Array.isArray(value.pages) && value.pages.length > 0
    && value.pages.every((page, index) => page?.page === index + 1 && typeof page.text === 'string');
}

/** Local, build-time text extraction. Cache lives outside published reader assets. */
export async function extractPdfText(filename, {cacheDir} = {}) {
  if (!cacheDir) throw Error('PDF 文本提取需要 cacheDir');
  const {hash} = await fileDigest(filename);
  const cacheFile = path.join(cacheDir, `${hash}.json`);
  const cached = await fs.readFile(cacheFile, 'utf8').then(JSON.parse).catch(error => {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return undefined;
    throw error;
  });
  if (validCache(cached, hash)) return {hash, pages:cached.pages, text:cached.pages.map(page => page.text).join('\n\n'), cached:true};

  const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = getDocument({
    data:new Uint8Array(await fs.readFile(filename)),
    cMapUrl:path.join(pdfjsRoot, 'cmaps').split(path.sep).join('/') + '/',
    cMapPacked:true,
    standardFontDataUrl:path.join(pdfjsRoot, 'standard_fonts').split(path.sep).join('/') + '/',
    useSystemFonts:false,
    verbosity:0,
  });
  const pages = [];
  try {
    const document = await loading.promise;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      try {
        pages.push({page:pageNumber, text:pdfPageText((await page.getTextContent()).items)});
      } finally { page.cleanup(); }
    }
  } finally { await loading.destroy(); }

  await fs.mkdir(cacheDir, {recursive:true});
  const temporary = cacheFile + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, JSON.stringify({version:cacheVersion, hash, pages}));
    await fs.rename(temporary, cacheFile);
  } finally { await fs.unlink(temporary).catch(error => {if(error.code !== 'ENOENT') throw error;}); }
  return {hash, pages, text:pages.map(page => page.text).join('\n\n'), cached:false};
}

/** files: iterable of [published asset id, local filename], normally inventory.files. */
export async function buildPdfSearch(files, {cacheDir} = {}) {
  const entries = [], warnings = [];
  const stats = {pdfs:0, extracted:0, cached:0, pages:0, failed:0};
  for (const [assetId, filename] of files) {
    if (path.extname(filename).toLowerCase() !== '.pdf') continue;
    stats.pdfs++;
    try {
      const result = await extractPdfText(filename, {cacheDir});
      stats[result.cached ? 'cached' : 'extracted']++;
      const title = path.basename(assetId, path.extname(assetId));
      for (const {page, text} of result.pages) {
        if (!text) continue;
        entries.push({id:`pdf:${assetId}:${page}`, assetId, page, text, title});
        stats.pages++;
      }
      if (!result.text.trim()) warnings.push(`${assetId}：未提取到可搜索文字（可能为扫描件）；仍可预览或下载原 PDF。`);
    } catch (error) {
      stats.failed++;
      warnings.push(`${assetId}：PDF 全文索引失败（${error.message}）；仍可预览或下载原 PDF。`);
    }
  }
  return {entries, warnings, stats};
}
