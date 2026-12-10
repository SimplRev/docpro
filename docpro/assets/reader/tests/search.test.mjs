import test from 'node:test';
import assert from 'node:assert/strict';
import {createSearchIndex, createTextSearchIndex, searchDocuments, highlightMatches, searchSnippet, markdownSearchText} from '../src/search.ts';

test('搜索抽取高亮文字，不消耗代码或转义里的等号',()=>{
  assert.equal(markdownSearchText('==重点== 和 `==原样==`'), '重点 和 ==原样==');
  assert.equal(markdownSearchText('\\==不高亮=='), '==不高亮==');
});

const source = (id, title, markdown, breadcrumb = '项目文档 / 业务依据') => ({id, title, markdown, breadcrumb});

test('预制搜索文本沿用当前显示标题和路径，不读取正文或重新解析Markdown',()=>{
 const entry={id:'one',title:'一、GPU监控',text:'Markdown 已在构建时提取。',breadcrumb:'当前分类'};
 const index=createTextSearchIndex([entry]);
 assert.deepEqual(index,[{...entry,foldedTitle:'一、gpu监控',foldedText:'markdown 已在构建时提取。'}]);
 assert.equal(searchDocuments(index,'gpu 提取').total,1);
});

test('中文全文检索保留标题、正文和完整分类路径', () => {
  const index = createSearchIndex([
    source('storage', '存储与目录', '个人目录放在机械盘，临时数据放在固态盘。', '一、业务与需求 / 资料'),
    source('network', '网络接入', '检查有线网卡和默认路由。'),
  ]);
  const result = searchDocuments(index, '机械盘');
  assert.equal(result.total, 1);
  assert.deepEqual(result.matches.map(item => item.id), ['storage']);
  assert.equal(result.matches[0].title, '存储与目录');
  assert.equal(result.matches[0].breadcrumb, '一、业务与需求 / 资料');
  assert.match(result.matches[0].text, /个人目录放在机械盘/);
});

test('英文匹配忽略大小写，并规范查询中的空格与换行', () => {
  const index = createSearchIndex([source('gpu', 'GPU Monitoring', 'Memory usage and temperature.')]);
  const result = searchDocuments(index, '  gPu\n MEMORY  ');
  assert.deepEqual(result.terms, ['gpu', 'memory']);
  assert.equal(result.total, 1);
  assert.equal(result.matches[0].id, 'gpu');
});

test('多个关键词按 AND 匹配，可以分别命中标题和正文', () => {
  const index = createSearchIndex([
    source('both', 'GPU 监控', '检查内存使用量。'),
    source('title-only', 'GPU 状态', '检查风扇。'),
    source('body-only', '存储监控', '检查内存使用量。'),
  ]);
  assert.deepEqual(searchDocuments(index, 'GPU 内存').matches.map(item => item.id), ['both']);
  assert.equal(searchDocuments(index, 'GPU 不存在的词').total, 0);
});

test('全部关键词标题命中优先，其次任一标题命中，并保持同级原顺序', () => {
  const index = createSearchIndex([
    source('body', '阅读指引', 'GPU 内存检查。'),
    source('partial-first', 'GPU 监控', '内存检查。'),
    source('title-all', 'GPU 内存', '检查完成标准。'),
    source('partial-second', 'GPU 状态', '内存检查。'),
  ]);
  assert.deepEqual(searchDocuments(index, 'GPU 内存').matches.map(item => item.id), [
    'title-all', 'partial-first', 'partial-second', 'body',
  ]);
});

test('Markdown 索引保留可见正文、链接文字、图片说明和代码，不索引目标网址', () => {
  const markdown = [
    '# 规范标题',
    '',
    '这里有 **醒目正文** 与 [参考链接](https://example.invalid/only-url-token)。',
    '![机架照片](images/only-image-url-token.png)',
    '',
    '`命令参数`',
    '```sh',
    'echo gpu',
    '```',
  ].join('\n');
  const index = createSearchIndex([source('format', '格式说明', markdown)]);
  for (const text of ['规范标题', '醒目正文', '参考链接', '机架照片', '命令参数', 'echo gpu']) {
    assert.ok(index[0].text.includes(text), text);
  }
  assert.doesNotMatch(index[0].text, /https:\/\/example\.invalid|only-url-token|only-image-url-token|\*\*|```/);
  assert.equal(searchDocuments(index, 'only-url-token').total, 0);
  assert.equal(searchDocuments(index, 'only-image-url-token').total, 0);
});

test('行内 script/style 的隐藏内容不进入索引，前后可见正文仍保留', () => {
  const index = createSearchIndex([
    source('inline-script', '脚本边界', '可见开始 <script type="text/javascript">phantom_script_token()</script> 可见结束'),
    source('inline-style', '样式边界', '可见开始 <STYLE media="screen">.phantom_style_token{color:red}</STYLE> 可见结束'),
  ]);
  for (const entry of index) {
    assert.match(entry.text, /可见开始/);
    assert.match(entry.text, /可见结束/);
  }
  assert.equal(searchDocuments(index, 'phantom_script_token').total, 0);
  assert.equal(searchDocuments(index, 'phantom_style_token').total, 0);
  assert.equal(markdownSearchText('开始 <script>hidden()</script> 中间 <style>.hidden{}</style> 结束'), '开始 中间 结束');
});

test('代码示例中的 script/style 字符串属于可见内容，必须继续可检索', () => {
  const markdown = [
    '`<script>visible_script_token()</script>`',
    '',
    '```html',
    '<style>.visible_style_token{color:red}</style>',
    '```',
  ].join('\n');
  const index = createSearchIndex([source('code-tags', '代码示例', markdown)]);
  assert.equal(searchDocuments(index, 'visible_script_token').total, 1);
  assert.equal(searchDocuments(index, 'visible_style_token').total, 1);
  assert.match(index[0].text, /<script>visible_script_token\(\)<\/script>/);
  assert.match(index[0].text, /<style>\.visible_style_token/);
});

test('C++、方括号和正则特殊字符按字面量匹配及高亮', () => {
  const index = createSearchIndex([source('literal', '工具用法', 'C++ 命令接收 [x] 与 a.b 参数。')]);
  assert.equal(searchDocuments(index, 'C++ [x]').total, 1);
  assert.equal(searchDocuments(index, 'a.b').total, 1);
  assert.equal(searchDocuments(index, 'a?b').total, 0);
  assert.equal(highlightMatches('C++ [x] a.b', ['c++', '[x]', 'a.b']), '<mark>C++</mark> <mark>[x]</mark> <mark>a.b</mark>');
});

test('高亮对原文和关键词中的 HTML 转义，不生成可执行标签', () => {
  const html = highlightMatches('<img src=x onerror=alert(1)> & GPU', ['<img', 'gpu']);
  assert.match(html, /<mark>&lt;img<\/mark>/);
  assert.match(html, /&amp;/);
  assert.match(html, /<mark>GPU<\/mark>/);
  assert.doesNotMatch(html, /<img\b|<script\b/i);
  assert.equal(highlightMatches('<script>alert(1)</script>', []), '&lt;script&gt;alert(1)&lt;/script&gt;');
});

test('高亮长词优先，避免短词拆分完整命中或产生嵌套 mark', () => {
  assert.equal(highlightMatches('OpenProject project', ['project', 'OpenProject']), '<mark>OpenProject</mark> <mark>project</mark>');
  assert.equal(highlightMatches('abc', ['ab', 'abc', 'bc']), '<mark>abc</mark>');
});

test('摘要围绕最早实际命中的关键词截取，并提示前后省略', () => {
  const text = '甲'.repeat(90) + '命中词' + '乙'.repeat(220);
  const snippet = searchSnippet(text, ['不存在', '命中词'], 100);
  assert.match(snippet, /^…/);
  assert.match(snippet, /命中词/);
  assert.match(snippet, /…$/);
  assert.ok(snippet.length <= 102);
  assert.equal(searchSnippet('简短正文', ['不存在']), '简短正文');
});

test('总命中数不受显示上限影响，默认显示前 60 条，可自定义上限', () => {
  const index = createSearchIndex(Array.from({length: 75}, (_, i) => source(`doc-${i}`, `监控记录 ${i}`, '检查 GPU 状态。')));
  const limited = searchDocuments(index, '监控');
  assert.equal(limited.total, 75);
  assert.equal(limited.matches.length, 60);
  assert.equal(limited.matches[0].id, 'doc-0');
  assert.equal(limited.matches.at(-1).id, 'doc-59');
  const custom = searchDocuments(index, '监控', 7);
  assert.equal(custom.total, 75);
  assert.equal(custom.matches.length, 7);
});

test('空查询、纯空白和无匹配时返回明确空结果', () => {
  const index = createSearchIndex([source('one', '监控', 'GPU 状态。')]);
  for (const query of ['', '   \n\t']) assert.deepEqual(searchDocuments(index, query), {terms: [], total: 0, matches: []});
  assert.deepEqual(searchDocuments(index, '不存在'), {terms: ['不存在'], total: 0, matches: []});
  assert.deepEqual(searchDocuments([], 'GPU'), {terms: ['gpu'], total: 0, matches: []});
});

