import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeHTML} from 'entities';
import {parse} from '@markmap/parse';
import {classicTheme} from '@markmap/render';
import {highlightSource, sourceCodeOptions, numberedCode, readMindTree, sourceMindmapTheme, rewriteMindmapLinks} from '../src/source-rich-content.ts';

const text = html => decodeHTML(html.replace(/<[^>]+>/g, ''));
const tree = data => readMindTree(JSON.stringify({format:'node_tree', data}));

test('All 15 Yuque tutorial languages are supported, including plain, Groovy and properties', () => {
  for (const language of ['bash','dockerfile','groovy','html','java','javascript','json','plain','properties','python','ruby','shell','sql','xml','yaml']) {
    assert.equal(highlightSource(language, '<tag> & "literal"\n').known, true, language);
  }
  assert.equal(highlightSource('unknown', '<script>&').html, '&lt;script&gt;&amp;');
  assert.equal(highlightSource(' PY ', 'print(1)').language, 'python');
});

test('Code metadata applies only to the adjacent Yuque code marker', () => {
  assert.deepEqual(sourceCodeOptions(), {numbered:false, wrap:false, ranges:''});
  assert.deepEqual(sourceCodeOptions('<p data-yq-ranges="1:4">not code</p>'), {numbered:false, wrap:false, ranges:''});
  assert.deepEqual(sourceCodeOptions('<div class="yq-code-options yq-wrap" data-yq-ranges="1:4,6:8"></div>'), {numbered:true, wrap:true, ranges:'1:4,6:8'});
  assert.deepEqual(sourceCodeOptions('<div class="yq-code-options"><span class="yq-code-name">app.py</span></div>'), {numbered:true, wrap:false, ranges:''});
});

test('Numbers and cross-token emphasis preserve exact copied code, including blank lines', () => {
  const html = numberedCode('<span class="hljs-string">a&amp;\nb</span>c\n', '1:4');
  assert.deepEqual([...html.matchAll(/<mark[^>]*>(.*?)<\/mark>/g)].map(match => decodeHTML(match[1])), ['&','b']);
  assert.deepEqual([...html.matchAll(/data-line="(\d+)"/g)].map(match => match[1]), ['1','2']);
  assert.equal(text(html), 'a&\nbc\n');
  for (const source of ['', '\n', '\n\n', 'last line', '  tabs\t中文😀\n\nlast\n', '<a> &amp; \' "']) {
    assert.equal(text(numberedCode(highlightSource('plain', source).html, '0:2,1:5')), source);
  }
});

test('jsMind preserves IDs, literal labels, child order, colors and collapsed branches', () => {
  const label = '**不是代码** <svg> [不是链接](https://example.org/)';
  const root = tree({id:'root-original', topic:label, rootFill:'#ededed', treeEdgeStroke:'#abcdef', children:[
    {id:'branch-b', topic:'B', expanded:false, treeEdgeStroke:'#123456', children:[{id:'child-c', topic:'C'}]},
    {id:'branch-a', topic:'A', expanded:true},
  ]});
  assert.deepEqual(root.content, [{type:'text', value:label}]);
  assert.deepEqual(root.children.map(node => node.id), ['branch-b','branch-a']);
  assert.deepEqual(root.data, {treeEdgeStroke:'#abcdef', rootFill:'#ededed'});
  assert.deepEqual(root.children[0].data, {fold:true, treeEdgeStroke:'#123456'});
  assert.deepEqual(root.children[1].data, {});
  assert.throws(() => tree({id:'a', topic:'x', children:[{id:'a', topic:'y'}]}));
  assert.throws(() => tree({id:'a', topic:'x', children:{}}));
});

test('Mindmap branch colors are inherited and folded badges count all descendants', () => {
  const root = tree({id:'root', topic:'R', rootFill:'#ededed', children:[
    {id:'branch', topic:'B', treeEdgeStroke:'#123456', expanded:false, children:[
      {id:'child', topic:'C', children:[{id:'leaf', topic:'L'}]},
    ]},
  ]});
  const theme = sourceMindmapTheme(root, classicTheme), branch = root.children[0];
  const context = {depth:1, path:['root','branch'], hasChildren:true, folded:true, direction:'right'};
  const shapes = theme.node.render(branch, {width:100, height:30}, context);
  assert.equal(shapes[0].stroke, '#123456');
  assert.equal(shapes.find(shape => shape.kind === 'text').runs[0].text, '2');
  const rootShape = theme.node.render(root, {width:100, height:30}, {...context, depth:0, folded:false})[0];
  assert.equal(rootShape.fill, '#ededed');
  const edge = theme.edge.render({x:0,y:0,side:'right'}, {x:10,y:10,side:'left'}, {source:branch,target:branch.children[0],node:context});
  assert.equal(edge[0].stroke, '#123456');
});

test('Mindmap document links are rewritten in the AST, including nested formatting', async () => {
  const root = parse('# Root\n- **[Doc](../intro.md#topic)**\n- [Web](https://example.org/)\n- [Missing](missing.md)').root;
  const seen = [];
  await rewriteMindmapLinks(root, href => {
    seen.push(href);
    return href === '../intro.md#topic' ? '#/intro.md?anchor=topic' : href.startsWith('https:') ? href : undefined;
  });
  assert.deepEqual(seen.sort(), ['../intro.md#topic','https://example.org/','missing.md'].sort());
  assert.equal(root.children[0].content[0].children[0].url, '#/intro.md?anchor=topic');
  assert.equal(root.children[1].content[0].url, 'https://example.org/');
  assert.deepEqual(root.children[2].content, [{type:'text',value:'Missing'}]);
});

test('Mindmap attachment URLs resolve once visible; a failed attachment retains its text', async () => {
  const root = parse('# Root\n- [Archive](./pack.zip)\n- [Lost](./lost.zip)').root;
  let loaded = 0;
  await rewriteMindmapLinks(root, href => async () => {
    loaded++;
    if (href.endsWith('lost.zip')) throw Error('not present');
    return 'blob:asset';
  });
  assert.equal(loaded, 2);
  assert.equal(root.children[0].content[0].url, 'blob:asset');
  assert.deepEqual(root.children[1].content, [{type:'text',value:'Lost'}]);
});
