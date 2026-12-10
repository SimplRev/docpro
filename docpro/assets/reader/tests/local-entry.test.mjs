import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const html = await fs.readFile(new URL('../index.html', import.meta.url), 'utf8');

test('双击源入口转到dist，保留查询串与文档锚点；HTTP开发入口不跳转', () => {
  const script = html.match(/<script id="local-file-entry">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, '源入口应提供file协议启动脚本');
  for (const [url, expected] of [
    ['file:///project/index.html', 'file:///project/dist/index.html'],
    ['file:///project/index.html?view=local#/doc/anchor', 'file:///project/dist/index.html?view=local#/doc/anchor'],
    ['http://127.0.0.1:5173/', null],
    ['http://127.0.0.1:4173/index.html', null],
  ]) {
    let redirected = null;
    const location = Object.assign(new URL(url), {replace(value) { redirected = value; }});
    vm.runInNewContext(script, {location, URL, document: {documentElement: {style: {}}}});
    assert.equal(redirected, expected);
  }
});

test('阅读器直接加载内容，不包含密码准入或认证依赖', async () => {
  assert.doesNotMatch(html, /id="(?:login|password)"|type="password"/);
  assert.match(html, /src="\.\/content\.js"/);
  const main = await fs.readFile(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(main, /start\(window\.DOCPRO_CONTENT\)/);
  assert.doesNotMatch(main, /keyFromPassword|remembered|showLogin|from '.\/auth'/);
});

test('初始页面显示无障碍加载指示，随后自动显示正文', () => {
  const loading=html.match(/<section id="loading"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.ok(loading);
  assert.match(loading,/role="status"/);
  assert.match(loading,/aria-label="正在加载文档"/);
  assert.doesNotMatch(loading.split('>')[0],/\bhidden\b/);
});
