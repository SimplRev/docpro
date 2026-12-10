import test from 'node:test';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {inspectMarkdown} from '../scripts/check-content.mjs';
import {localLinks, resolvedFile} from '../scripts/content.mjs';

test('一级标题统计忽略代码围栏和行内代码，支持Setext标题', () => {
  const result = inspectMarkdown('# 文档\n\n```md\n# 不是标题\n```\n\n`# 也不是标题`\n');
  assert.equal(result.h1, 1);
  assert.deepEqual(result.fenceErrors, []);
  assert.equal(inspectMarkdown('标题\n=====\n').h1, 1);
});

test('围栏校验支持反引号、波浪号、长围栏与嵌套容器', () => {
  assert.deepEqual(inspectMarkdown('# T\n\n````md\n```\n````\n\n> ~~~sh\n> true\n> ~~~\n\n- ```js\n  true\n  ```\n').fenceErrors, []);
  assert.deepEqual(inspectMarkdown('# T\n\n```js\ntrue\n').fenceErrors, [3]);
  assert.equal(inspectMarkdown('# T\n\n~~~~\n~~~\n').fenceErrors.length, 1);
});

test('提取Markdown、引用式与HTML链接，不提取围栏和行内代码', () => {
  const result = inspectMarkdown('# T\n\n[页](index.md) ![图](image.png) [附件][data]\n\n[data]: data.json\n\n<a href="other.md">查看</a><img src="other.png">\n\n`[忽略](inline.md)`\n\n```md\n[忽略](code.md)\n```\n');
  assert.deepEqual(result.links, ['index.md', 'image.png', 'data.json', 'other.md', 'other.png']);
  assert.equal(inspectMarkdown('[旧](file:///Users/old/a.md)').links.length, 1);
});

test('来源解析保留相对路径、编码、文件协议，并移除行号和锚点', () => {
  const current = path.resolve('/workspace/project/content/01-项目与协作/会议.md');
  assert.equal(resolvedFile('../02-业务与需求/需求.md#范围', current), path.resolve('/workspace/project/content/02-业务与需求/需求.md'));
  assert.equal(resolvedFile('../02-%E4%B8%9A%E5%8A%A1%E4%B8%8E%E9%9C%80%E6%B1%82/需求.md?download=1', current), path.resolve('/workspace/project/content/02-业务与需求/需求.md'));
  assert.equal(resolvedFile('/workspace/code.py:12', current), path.resolve('/workspace/code.py'));
  assert.equal(resolvedFile(pathToFileURL(path.resolve('/workspace/code.py')).href+':12#source', current), path.resolve('/workspace/code.py'));
  assert.equal(resolvedFile('%E0%A4%A', current), undefined);
});

test('来源依赖只提取本地引用，不将外部网址、片段或数据内嵌为正文', () => {
  const source = '[本地](说明.md) [官网](https://example.invalid) [邮箱](mailto:team@example.invalid) [章节](#小节) ![图](data:image/png;base64,AA==)';
  assert.deepEqual(localLinks(source).map(decodeURIComponent), ['说明.md']);
});
