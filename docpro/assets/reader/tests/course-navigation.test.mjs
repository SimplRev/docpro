import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {buildDocumentTree} from '../src/document-tree.ts';
import {renderDocumentTree} from '../src/document-tree-view.ts';

const source=await fs.readFile(new URL('../src/main.ts',import.meta.url),'utf8');
test('来源父子关系覆盖平面存储目录，排序和定位沿新父链',()=>{
 const first='content/course/day01.md',second='content/course/day02.md',child='content/course/install.md';
 const pages=[{id:first,title:'Day01',section:'course',presentation:{order:1,nav:{identity:true}}},{id:second,title:'Day02',section:'course',presentation:{order:2,nav:{identity:true}}},{id:child,title:'准备',section:'course',presentation:{order:3,parent:first,nav:{identity:true}}}];
 const home='content/course/首页.md';pages.push({id:home,title:'首页',section:'course',presentation:{nav:{identity:true}}});
 const {roots,docs,pageNodes}=buildDocumentTree({home,sections:[{id:'course',title:'课程',landing:home}],documents:{}},pages);
 assert.deepEqual(Array.from(roots[0].children,n=>n.pageId),[first,second]);
 assert.equal(roots[0].pageId,home);assert.equal(pageNodes.has(home),false);
 assert.equal(docs.get(home).title,'首页');
 assert.equal(pageNodes.get(child).parent,pageNodes.get(first));assert.equal(pageNodes.get(child).depth,2);
});
test('平铺保留日课和补充标签、原链接和父链，不把单一根分类自动平铺',()=>{
 const dir='content/course/',home=dir+'home.md',first=dir+'day01.md',child=dir+'setup.md',extra=dir+'api.md';
 const roles={[first]:{order:1,nav:{identity:true},icon:'tabler:terminal-2'},[child]:{order:1,nav:{identity:true},parent:first},[extra]:{order:2,nav:{label:'补充'}}};
 const folder=dir+'notes/',note=folder+'a.md';
 roles[folder]={order:3,nav:{identity:true},icon:'tabler:archive'};roles[note]={order:1,nav:{identity:true}};
 for(const flat of [false,true]){
  const pages=[[home,'首页'],[first,'Day01'],[child,'准备'],[extra,'接口'],[note,'笔记']].map(([id,title])=>({id,title,section:'course',presentation:roles[id]}));
  const config={home,sections:[{id:'course',title:'课程内容',landing:home,showChildrenAtRoot:flat}],documents:roles};
  pages.forEach(Object.freeze);
  const {roots,pageNodes,navNodes,docs}=buildDocumentTree(config,pages);
  assert.equal(docs.get(extra).title,'补充 · 接口');
  assert.equal(pages.find(p=>p.id===extra).title,'接口');
  assert.equal(buildDocumentTree(config,pages).docs.get(extra).title,'补充 · 接口');
  assert.equal(pageNodes.get(first).kind,'document');
  assert.ok(renderDocumentTree(roots,new Set()).includes('href="#/'+encodeURIComponent(first)+'"'));
  assert.equal(roots.length,flat?3:1);assert.equal(navNodes.has('section:course'),!flat);
  if(flat){assert.deepEqual(Array.from(roots,n=>[n.title,n.pageId]),[['Day01',first],['补充 · 接口',extra],['notes',undefined]]);assert.equal(roots[0].icon,undefined);assert.equal(roots[2].icon,roles[folder].icon);assert.equal(roots[0].parent,undefined)}
  assert.equal(pageNodes.get(child).parent,pageNodes.get(first));assert.equal(pageNodes.get(child).depth,flat?1:2);
  assert.equal(pages[0].title,'首页');
 }
});
test('纯文档按声明区分目录与文件，即使名称与内部标识相似',()=>{
 const id='section:notes.md';
 const tree=[{kind:'folder',id:'empty',title:'目录',children:[]},
  {kind:'document',id,title:'<笔记>',pageId:id,children:[]}];
 const {roots,count,pageNodes}=buildDocumentTree({mode:'documents',tree},[{id},{id:'home',generated:true}]);
 assert.equal(count,1);
 assert.equal(pageNodes.get(id),roots[1]);
 const html=renderDocumentTree(roots,new Set());
 assert.ok(html.includes('data-toggle="empty"'));
 assert.ok(html.includes('href="#/section%3Anotes.md"'));
 assert.ok(html.includes('&lt;笔记&gt;'));
 assert.doesNotMatch(html,/data-toggle="section:notes\.md"/);
});
test('封面使用显式cover与实际高度，没有配置时不把logo冒充封面',()=>{
 assert.match(source,/payload\.config\.project\.cover/);
 assert.doesNotMatch(source,/if\(id===home\).*project\.logo/);
 assert.match(source,/height=cover\.offsetHeight\+cover\.offsetTop/);
 assert.doesNotMatch(source,/Math\.min\(scroller\.scrollTop,330\)/);
});
test('悬浮封面滚动时连同上边距和阴影退出，返回顶部后恢复位置',()=>{
 const handler=source.match(/function markOutline\(\)\{[\s\S]*?\n\}/)?.[0];assert.ok(handler);
 const cover={offsetHeight:300,offsetTop:18,style:{}},outline={style:{}},scroller={scrollTop:0};
 const mark=vm.runInNewContext(stripTypeScriptTypes(handler)+';markOutline',{current:{id:'home'},home:'home',headings:[],scroller,$:id=>id==='cover-banner'?cover:outline});
 mark();assert.equal(cover.style.transform,'translateY(-0px)');assert.equal(outline.style.paddingTop,'357px');
 scroller.scrollTop=200;mark();assert.equal(cover.style.transform,'translateY(-200px)');
 scroller.scrollTop=800;mark();assert.equal(cover.style.transform,'translateY(-350px)');assert.equal(outline.style.paddingTop,'43px');
 scroller.scrollTop=0;mark();assert.equal(cover.style.transform,'translateY(-0px)');
});
test('封面四边清晰，投影在图外，不套相框且让出滚动条',async()=>{
 const css=await fs.readFile(new URL('../src/reader-baseline.css',import.meta.url),'utf8');
 assert.match(css,/right: calc\(var\(--cover-inset\) \+ 14px\)/);
 assert.match(css,/\.cover-banner \{[^}]*padding: 0; border: 0; background: transparent; box-shadow:/);
 assert.doesNotMatch(css,/\.cover-banner(?: img)? \{[^}]*(?:mask|filter|backdrop-filter)[\w-]*:/);
 assert.doesNotMatch(css,/\.cover-banner img \{[^}]*border(?:-radius)?:/);
 assert.doesNotMatch(css,/\.cover-banner img \{[^}]*(?:filter|backdrop-filter):/);
 assert.match(css,/padding-top: calc\(var\(--cover-height\) \+ 36px\)/);
 assert.match(css,/\.cover-banner \{[^}]*top: 0;/);
 assert.match(css,/\.workspace:has\(\.has-cover\) \.topbar::after \{[^}]*height: 12px;[^}]*linear-gradient\(to bottom/);
 assert.match(css,/--cover-inset: 10px/);
});
test('侧栏书脊与页眉短投影区分层次，不遮挡点击且正文保留可读行距',async()=>{
 const css=await fs.readFile(new URL('../src/reader-baseline.css',import.meta.url),'utf8');
 assert.match(css,/\.sidebar \{[^}]*border: 0;/);
 assert.match(css,/\.topbar \{[^}]*border: 0;/);
 assert.match(css,/\.sidebar::after \{[^}]*linear-gradient[^}]*pointer-events: none/);
 assert.match(css,/\.topbar::after \{[^}]*radial-gradient[^}]*pointer-events: none/);
 assert.match(css,/\.document-scroll \{[^}]*padding: 40px 36px 80px 44px/);
 assert.match(css,/--article-max-width: 1000px;/);
 assert.match(css,/\.article \{[^}]*--article-scale: 1;[^}]*max-width: var\(--article-max-width\)[^}]*font-size: var\(--article-size, 1rem\); line-height: calc\(28px \* var\(--article-scale\)\)/);
 assert.match(css,/body.outline-collapsed \.document-scroll \{[^}]*100% - var\(--article-max-width\)/);
 assert.match(css,/100vw - var\(--outline-width\) - var\(--article-max-width\) - 80px/);
 assert.match(css,/100vw - var\(--sidebar-width\) - var\(--outline-width\) - var\(--article-max-width\) - 98px/);
 assert.doesNotMatch(css,/(?:820|900|918)px/);
});
