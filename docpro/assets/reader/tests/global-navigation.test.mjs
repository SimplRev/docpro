import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {localRuntime,projectURL,readRegistry,clampPanel,currentProjectPath,createFocusReporter,clearRegisteredReadingPositions,preferredSiblings,favoriteLeaves} from '../src/global-navigation.ts';

const runtime={projectId:'template-software',apiBase:'/api',token:'test-nonce'};
const leaf={id:'01',name:'软件模板',desc:'模板说明',child:[],projectId:'template-software',path:'/skill/assets/templates/software',url:'/p/template-software/#/content',available:true};
const source=await fs.readFile(new URL('../src/global-navigation.ts',import.meta.url),'utf8');

test('Typora入口在点击时取当前文档，成功关闭菜单，失败留在原处提示并允许重试',async()=>{
 const handler=source.match(/ openTypora.onclick=async\(\)=>\{[\s\S]*?\n \};/)?.[0];assert.ok(handler);
 const openTypora={disabled:false,setAttribute(){},removeAttribute(){}},typoraStatus={hidden:true,textContent:''},menu={hidden:false};
 const calls=[];let current='第一篇.md',fail=false;
 vm.runInNewContext(stripTypeScriptTypes(handler),{openTypora,typoraStatus,runtime,getCurrentDocument:()=>current,
  request:async(url,body)=>{calls.push([url,body.document]);if(fail)throw Error('not installed')},
  document:{getElementById:id=>id==='reader-menu'?menu:{setAttribute(){}}},encodeURIComponent,
 });
 current='目录/第二篇.md';await openTypora.onclick();
 assert.deepEqual(calls,[['/projects/template-software/open-typora','目录/第二篇.md']]);assert.equal(menu.hidden,true);assert.equal(openTypora.disabled,false);
 menu.hidden=false;fail=true;await openTypora.onclick();assert.equal(menu.hidden,false);assert.equal(typoraStatus.hidden,false);assert.match(typoraStatus.textContent,/Typora/);assert.equal(openTypora.disabled,false);
 openTypora.disabled=true;await openTypora.onclick();assert.equal(calls.length,2);
});

function navigationFixture(favorites=new Set()){
 let reloads=0;
 const handler=source.match(/ function renderNodes\([^\n]*\{[\s\S]*?\n \}/)?.[0];assert.ok(handler);
 const tips=[],opened=[];
 const element=tag=>({tag,children:[],attributes:{},dataset:{},events:new Map(),classList:{values:new Set(),add(...names){names.forEach(name=>this.values.add(name))}},
  setAttribute(key,value){this.attributes[key]=value},append(...children){this.children.push(...children)},
  toggleAttribute(key,value){if(value)this.attributes[key]='';else delete this.attributes[key]},insertAdjacentHTML(_where,markup){this.icon=markup},
  addEventListener(name,handler){const handlers=this.events.get(name)||[];handlers.push(handler);this.events.set(name,handlers)},
 });
 const render=vm.runInNewContext(stripTypeScriptTypes(handler)+';renderNodes',{
  runtime,projectURL,currentProjectPath,location:{href:'http://127.0.0.1:4317/'},document:{createElement:element},reloadCurrentProject:()=>reloads++,
  openGroup:(node,_row,depth)=>opened.push({name:node.name,depth}),closePanels(){},tip:(_row,desc)=>tips.push(desc),hideTip(){},closeTimer:undefined,clearTimeout(){},
  preferredSiblings,preferences:{order:new Map(),favorites},favoriteStar:'<svg/>',nodeKey:node=>node.id,bindDrag:row=>{row.draggable=true},dragged:undefined,contextRow:undefined,showFavoriteMenu(){},
 });
 return {render,element,tips,opened,reloads:()=>reloads};
}

test('当前项目拦截普通点击以刷新，其余项目沿原链接跳转',()=>{
 const f=navigationFixture(),container=f.element('nav');
 const leaf=id=>({id:'01',name:id,desc:'',child:[],available:true,projectId:id,path:'/notes',url:'/open/'+id});
 f.render([leaf(runtime.projectId),leaf('other')],container,0);
 const [current,other]=container.children;
 let prevented=0;
 for(const handler of current.events.get('click'))handler({button:0,preventDefault:()=>prevented++});
 for(const handler of current.events.get('click'))handler({button:0,metaKey:true,preventDefault:()=>prevented++});
 assert.equal(f.reloads(),1);assert.equal(prevented,1);assert.equal(other.events.has('click'),false);
});

test('项目导航移到顶部下拉，正文不预留右栏，名称与子菜单仍单行省略',async()=>{
 const css=await fs.readFile(new URL('../src/global-navigation.css',import.meta.url),'utf8');
 assert.match(css,/\.docpro-navigation\s*\{[^}]*position: relative/);
 assert.match(css,/\.reading-pane \{ margin-right: 0; \}/);
 assert.doesNotMatch(css,/--docpro-rail-space|864px|1100px/);
 assert.match(source,/class="docpro-nav-card" id="docpro-nav-card" hidden/);
 assert.match(css,/\.docpro-navigation::before \{[^}]*width: 1.5px;[^}]*background: #b9b8b5;[^}]*clip-path: polygon/);
 assert.doesNotMatch(css,/\.docpro-nav-divider/);
 assert.doesNotMatch(source,/class="docpro-nav-divider"/);
 assert.match(css,/\.docpro-nav-toggle:hover[^}]*background: var\(--reader-focus-surface\)/);
 assert.match(css,/\.docpro-nav-flyout \{[^}]*z-index: 2;/);
 assert.match(css,/\.docpro-nav-tooltip \{[^}]*z-index: 3;/);
 assert.match(css,/\.docpro-nav-label\s*\{[^}]*min-width: 0;[^}]*overflow: hidden;[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis/);
 assert.doesNotMatch(css,/\.docpro-nav-row\s*\{[^}]*overflow-wrap: anywhere/);
});

test('长名称原文完整保留，悬停和键盘聚焦都提示全名与说明',()=>{
 const f=navigationFixture(),container=f.element('nav'),name='保险 Agent 在线教程 — 很长的完整项目名📚';
 f.render([{...leaf,name}],container,0);const row=container.children[0];
 assert.equal(row.children[0].className,'docpro-nav-label');assert.equal(row.children[0].textContent,name);
 for(const action of ['pointerenter','focus'])for(const handler of row.events.get(action))handler({pointerType:'mouse'});
 assert.deepEqual(f.tips,[name+' — 模板说明',name+' — 模板说明']);
 const unavailable=f.element('nav');f.render([{...leaf,name,desc:'',available:false}],unavailable,0);
 for(const handler of unavailable.children[0].events.get('focus'))handler();
 assert.equal(f.tips.at(-1),name+'；项目尚未生成或不可用');
});

test('下拉保留分类原名，当前祖先与叶子都高亮且分类可继续展开',()=>{
 const f=navigationFixture(),root=f.element('nav'),group={id:'01',name:'学习资料',desc:'',child:[leaf]};
 f.render([group],root,0);assert.equal(root.children.length,1);const parent=root.children[0];
 assert.equal(parent.tag,'button');assert.equal(parent.children[0].textContent,'学习资料');assert.equal(parent.children[0].children.length,0);
 assert.equal(parent.attributes['aria-expanded'],'false');assert.equal(parent.classList.values.has('is-current'),true);assert.equal(parent.classList.values.has('has-current-project'),true);
 assert.equal(parent.attributes['aria-current'],'location');
 parent.onclick();assert.deepEqual(f.opened,[{name:'学习资料',depth:0}]);
 const submenu=f.element('nav');f.render(group.child,submenu,1);const current=submenu.children[0];
 assert.equal(current.classList.values.has('is-current'),true);assert.equal(current.attributes['aria-current'],'page');
 assert.equal(current.children[0].textContent,leaf.name);
});

test('深层路径上每一级分类都用焦点底纹，列表始终只显示自身名称',()=>{
 const f=navigationFixture(),root=f.element('nav'),group={id:'01',name:'横向合作分类',desc:'分类说明',child:[{id:'01',name:'工程研发',desc:'',child:[leaf]}]};
 const path=currentProjectPath([group],runtime.projectId);assert.deepEqual(path.map(item=>item.name),['横向合作分类','工程研发','软件模板']);
 f.render([group],root,0);const parent=root.children[0];assert.equal(parent.children[0].textContent,'横向合作分类');assert.equal(parent.classList.values.has('is-current'),true);
 for(const handler of parent.events.get('focus'))handler();assert.equal(f.tips[0],'横向合作分类 — 分类说明');
 const submenu=f.element('nav');f.render(group.child,submenu,1);assert.equal(submenu.children[0].children[0].textContent,'工程研发');assert.equal(submenu.children[0].classList.values.has('has-current-project'),true);
});

test('其他根节点和无当前项目分类保持原文字；不可用叶子不产生选中组合',()=>{
 for(const changed of [{projectId:'other-project'},{available:false}]){
  const f=navigationFixture(),root=f.element('nav'),group={id:'01',name:'科研',desc:'',child:[{...leaf,...changed}]};
  assert.deepEqual(currentProjectPath([group],runtime.projectId),[]);f.render([group],root,0);const parent=root.children[0];
  assert.equal(parent.children[0].textContent,'科研');assert.equal(parent.children[0].children.length,0);assert.equal(parent.classList.values.has('is-current'),false);assert.equal(parent.attributes['aria-current'],undefined);
 }
 const f=navigationFixture(),root=f.element('nav');f.render([leaf],root,0);assert.equal(root.children[0].attributes['aria-current'],'page');assert.equal(root.children[0].classList.values.has('has-current-project'),false);
});

test('组合分类与项目名放宽并居中，当前项使用按钮同底纹而非黑竖线',async()=>{
 const css=await fs.readFile(new URL('../src/global-navigation.css',import.meta.url),'utf8');
 assert.match(css,/\.docpro-navigation\s*\{[^}]*flex: none; width: max-content; max-width: 268px;/);
 assert.match(css,/\.docpro-nav-toggle\s*\{[^}]*width: max-content; max-width: 100%; margin-left: auto;/);
 for(const name of ['docpro-nav-card','docpro-nav-flyout'])assert.match(css,new RegExp('\\.'+name+' \\{[^}]*width: max-content; min-width: 104px;'));
 assert.match(css,/\.docpro-nav-ancestor\s*\{[^}]*max-width: 6em;[^}]*text-overflow: ellipsis;[^}]*font-size: inherit/);
 assert.match(css,/\.docpro-nav-project\s*\{[^}]*max-width: 10em;[^}]*text-overflow: ellipsis/);
 assert.match(css,/\.docpro-nav-row\.is-current\s*\{[^}]*background: var\(--reader-focus-surface\); color: var\(--reader-focus\)/);
 assert.doesNotMatch(css,/border-left(?:-color)?:/);
 for(const selector of ['docpro-nav-row','docpro-nav-toggle','docpro-nav-tools','docpro-nav-combined'])assert.match(css,new RegExp('\\.'+selector+' \\{[^}]*justify-content: center;'));
 assert.match(css,/\.docpro-nav-row\.is-group::before \{ flex: none; content: '‹'/);
});

test('顶部竖线到两侧按钮使用同一间距，窄屏不叠加额外偏移',async()=>{
 const css=await fs.readFile(new URL('../src/global-navigation.css',import.meta.url),'utf8');
 assert.match(css,/\.topbar-actions \{ --project-divider-gap: 12px; gap: var\(--project-divider-gap\);/);
 assert.match(css,/\.docpro-navigation \{[^}]*margin-left: 0; padding-left: var\(--project-divider-gap\);/);
 assert.match(css,/\.docpro-navigation::before \{[^}]*transform: translate\(-50%, -50%\);/);
 assert.match(css,/@media \(max-width: 760px\) \{\s*body.has-docpro-navigation .topbar-actions \{ --project-divider-gap: 8px;/);
 assert.doesNotMatch(css,/margin-left: [1-9]\d*px/);
 // 图标按钮桌面28px、窄屏44px，实际圆点到按钮边缘约7px/15px。
 // 项目名左侧对齐这段视觉留白，不复用给右侧箭头预留的26px/20px。
 assert.match(css,/padding: 5px 26px 5px 7px;/);
 assert.match(css,/padding: 5px 20px 5px 15px;/);
});

test('本机服务必须显式注入；独立file与外部页面不启用API能力',()=>{
 assert.deepEqual(localRuntime(runtime,'http://127.0.0.1:4317/p/software/'),runtime);
 assert.deepEqual(localRuntime(runtime,'http://localhost:4317/'),runtime);
 for(const url of ['file:///skill/index.html','https://example.com/','http://127.0.0.1.example.com/'])assert.equal(localRuntime(runtime,url),undefined);
 for(const value of [undefined,{}, {...runtime,token:''},{...runtime,apiBase:'https://evil.test/api'}])assert.equal(localRuntime(value,'http://127.0.0.1:4317/'),undefined);
});

test('只有可用叶子返回同源链接，分组及不可用项目不导航',()=>{
 const base='http://127.0.0.1:4317/p/research/';
 assert.equal(projectURL(leaf,base),'http://127.0.0.1:4317/p/template-software/#/content');
 for(const changed of [{child:[leaf]},{available:false},{path:undefined},{projectId:undefined},{url:'javascript:alert(1)'},{url:'file:///Users/private'},{url:'https://evil.test/'},{url:'http://127.0.0.1:9999/'}])assert.equal(projectURL({...leaf,...changed},base),undefined);
});

test('森林按同级id排序但不改变原对象，重复及异常结构拒绝',()=>{
 const input={schemaVersion:1,nodes:[{...leaf,id:'02'},{id:'01',name:'分组',desc:'',child:[{...leaf,id:'02'},{...leaf,id:'01'}]}],lastProject:leaf.path};
 const result=readRegistry(input);assert.deepEqual(result.nodes.map(n=>n.id),['01','02']);assert.deepEqual(result.nodes[0].child.map(n=>n.id),['01','02']);assert.equal(input.nodes[0].id,'02');
 for(const value of [{schemaVersion:2,nodes:[]},{schemaVersion:1,nodes:[leaf,leaf]},{schemaVersion:1,nodes:[{...leaf,id:'00'}]},{schemaVersion:1,nodes:[{...leaf,child:null}]}])assert.throws(()=>readRegistry(value));
});

test('收藏只从注册叶子取快捷入口，排序不篡改原树也不带入其他分类',()=>{
 const other={...leaf,id:'02',path:'/other'},branch={id:'03',name:'分类',desc:'',child:[other]},fresh={...leaf,id:'04',path:'/fresh'};
 const tree=[leaf,branch,fresh];
 assert.deepEqual(favoriteLeaves(tree,new Set(['/other','/missing',leaf.path])),[other,leaf]);
 assert.deepEqual(preferredSiblings(tree,['project:/other','group:03:分类','project:'+leaf.path,'project:'+leaf.path]),[branch,leaf,fresh]);
 assert.deepEqual(tree,[leaf,branch,fresh]);assert.deepEqual(branch.child,[other]);
});

test('右键菜单只绑定叶子，原树所有节点可拖而收藏快捷入口不可拖',()=>{
 const f=navigationFixture(new Set([leaf.path])),tree=f.element('nav'),quick=f.element('nav'),branch={id:'02',name:'分类',desc:'',child:[leaf]};
 f.render([leaf,branch],tree,0);f.render([leaf],quick,0,null);
 assert.ok(tree.children[0].events.has('contextmenu'));assert.equal(tree.children[1].events.has('contextmenu'),false);
 assert.ok(tree.children.every(row=>row.draggable));assert.equal(quick.children[0].draggable,undefined);
 assert.ok(quick.children[0].events.has('contextmenu'));
 for(const row of [tree.children[0],quick.children[0]]){assert.equal(row.attributes['data-favorited'],'');assert.match(row.icon,/<svg/);assert.equal(row.children[0].textContent,leaf.name)}
 assert.equal(tree.children[1].attributes['data-favorited'],undefined);
 assert.doesNotMatch(source,/docpro-nav-favorites-title/);
});

test('菜单在右侧向左展开，底边与窄屏边缘夹紧',()=>{
 assert.deepEqual(clampPanel({left:1100,top:140},{width:200,height:350},{width:1280,height:800}),{left:900,top:140});
 assert.deepEqual(clampPanel({left:150,top:740},{width:200,height:350},{width:390,height:800}),{left:8,top:442});
 assert.deepEqual(clampPanel({left:20,top:-30},{width:200,height:120},{width:390,height:800}),{left:8,top:8});
});

test('首次与路由变化仅前台登记；同页重复、后台和非文档hash不写',async()=>{
 const calls=[];let visible=true;const report=createFocusReporter(async hash=>calls.push(hash),()=>visible,()=>assert.fail('unexpected error'));
 await report('#/first');await report('#/first');await report('');visible=false;await report('#/background');visible=true;await report('#/second');
 assert.deepEqual(calls,['#/first','#/second']);
});

test('快速路由更新串行提交，后台切换阻止排队旧写入',async()=>{
 const calls=[];let visible=true,release;const report=createFocusReporter(async hash=>{calls.push(hash);if(hash==='#/first')await new Promise(resolve=>release=resolve)},()=>visible,()=>assert.fail('unexpected error'));
 const first=report('#/first');await Promise.resolve();const second=report('#/second');assert.deepEqual(calls,['#/first']);visible=false;release();await Promise.all([first,second]);assert.deepEqual(calls,['#/first']);
 visible=true;await report('#/second');assert.deepEqual(calls,['#/first','#/second']);
});

test('保存失败不阻断阅读，同一路由可显式重试',async()=>{
 let attempts=0,errors=0;const report=createFocusReporter(async()=>{if(++attempts===1)throw new Error('offline')},()=>true,()=>errors++);
 await report('#/first');await report('#/first');assert.equal(attempts,2);assert.equal(errors,1);
});

test('清空等待在途焦点写入并丢弃旧队列，完成后允许新的阅读记录',async()=>{
 const calls=[];let release;
 const report=createFocusReporter(async hash=>{calls.push(hash);if(hash==='#/old')await new Promise(resolve=>release=resolve)},()=>true,()=>assert.fail('unexpected error'));
 const active=report('#/old');await Promise.resolve();const queued=report('#/queued');
 const reset=report.reset(async()=>calls.push('RESET'));report('#/during-reset');release();
 await Promise.all([active,queued,reset]);assert.deepEqual(calls,['#/old','RESET']);
 await report('#/new');assert.deepEqual(calls,['#/old','RESET','#/new']);
});

test('清空接口失败会恢复正常记录，同一路由可以重试',async()=>{
 const calls=[],report=createFocusReporter(async hash=>calls.push(hash),()=>true,()=>{});
 await report('#/page');await assert.rejects(report.reset(async()=>{throw Error('offline')}));
 await report('#/page');assert.deepEqual(calls,['#/page','#/page']);
});

test('按注册表精确清理正式及预览项目的阅读记录，保留布局与未登记数据',()=>{
 const values=new Map([
  ['docpro:docpro-preview-template-software:reader-v1',JSON.stringify({lastDoc:'old',positions:{old:200},expanded:['chapter'],sidebarCollapsed:true})],
  ['docpro:real-project:reader-v1','{"lastDoc":"old","positions":{"old":100},"outlineCollapsed":true}'],
  ['docpro:docpro-preview-unregistered:reader-v1','{"lastDoc":"keep"}'],['other-site','keep'],
  ['docpro:unavailable:reader-v1','{"lastDoc":"keep"}'],
  ['docpro:docpro-preview-template-general:reader-v1','broken-json'],
 ]);
 const nodes=[{...leaf,readingId:'docpro-preview-template-software'},
  {id:'02',name:'真实项目',desc:'',child:[{...leaf,projectId:'real-project',readingId:'real-project'}]},
  {...leaf,id:'03',readingId:'docpro-preview-template-general'},
  {...leaf,id:'04',readingId:'unavailable',available:false},
  {...leaf,id:'05',readingId:'no-saved-state'},
 ];
 clearRegisteredReadingPositions({getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},nodes);
 assert.deepEqual(JSON.parse(values.get('docpro:docpro-preview-template-software:reader-v1')),{sidebarCollapsed:true});
 assert.deepEqual(JSON.parse(values.get('docpro:real-project:reader-v1')),{outlineCollapsed:true});
 for(const id of ['docpro-preview-unregistered','unavailable'])assert.equal(values.get('docpro:'+id+':reader-v1'),'{"lastDoc":"keep"}');
 assert.equal(values.get('other-site'),'keep');assert.equal(values.get('docpro:docpro-preview-template-general:reader-v1'),'broken-json');assert.equal(values.has('docpro:no-saved-state:reader-v1'),false);
});

test('不通过前缀或服务路由标识猜测阅读记录键',()=>{
 const values=new Map([['docpro:template-software:reader-v1','{"lastDoc":"keep"}'],['docpro:docpro-preview-template-software:reader-v1','{"lastDoc":"keep"}']]);
 const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 clearRegisteredReadingPositions(storage,[leaf,{...leaf,id:'02',readingId:'invalid:id'}]);
 assert.deepEqual([...values.values()],['{"lastDoc":"keep"}','{"lastDoc":"keep"}']);
});

test('按钮清空前读取最新登记，后端失败时不清本地记录也不跳首页',async()=>{
 const binding=source.match(/ clearFocus\.onclick=async\(\)=>\{[\s\S]*?\n \};/)?.[0];assert.ok(binding);
 const calls=[],errors=[],values=new Map([['docpro:new-project:reader-v1','{"lastDoc":"old"}']]);let fail=false;
 const clearFocus={disabled:false,setAttribute(){},removeAttribute(){}},registry={schemaVersion:1,nodes:[{...leaf,projectId:'new-project',readingId:'new-project'}]};
 vm.runInNewContext(stripTypeScriptTypes(binding),{
  clearFocus,runtime,recordFocus:{reset:action=>action()},hideTip(){},readRegistry,clearRegisteredReadingPositions,
  localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
  request:async path=>{calls.push(path);if(path==='/registry')return {json:async()=>registry};if(fail)throw Error('offline')},
  status:{hidden:false},toggle:{classList:{remove(){}}},focusFailed:false,closeNavigation(){},
  onFocusReset:async()=>calls.push('HOME'),showStatus:message=>errors.push(message),
 });
 await clearFocus.onclick();assert.deepEqual(calls,['/registry','/projects/template-software/reset-focus','HOME']);assert.equal(values.get('docpro:new-project:reader-v1'),'{}');assert.equal(clearFocus.disabled,false);
 calls.length=0;values.set('docpro:new-project:reader-v1','{"lastDoc":"keep"}');fail=true;
 await clearFocus.onclick();assert.deepEqual(calls,['/registry','/projects/template-software/reset-focus']);assert.equal(values.get('docpro:new-project:reader-v1'),'{"lastDoc":"keep"}');assert.deepEqual(errors,['清空焦点记录失败']);assert.equal(clearFocus.disabled,false);
});

test('下拉贴在顶部当前项目按钮下方，窄屏与视口底边夹紧',()=>{
 const handler=source.match(/ function align\(keepPanels=false\)\{[\s\S]*?\n \}/)?.[0];assert.ok(handler);
 let rect={bottom:48,left:830,right:1030},height=900;const positions={};
 const align=vm.runInNewContext(stripTypeScriptTypes(handler)+';align',{
  closePanels(){},get innerHeight(){return height},innerWidth:1050,
  root:{style:{setProperty:(key,value)=>positions[key]=value}},toggle:{getBoundingClientRect:()=>rect},card:{getBoundingClientRect:()=>({width:100})},
 });
 align();assert.deepEqual(positions,{'--docpro-nav-top':'56px','--docpro-nav-right':'70px'});
 rect={bottom:800,left:1000,right:1048};align();assert.equal(positions['--docpro-nav-top'],'800px');assert.equal(positions['--docpro-nav-right'],'8px');
});

test('鼠标先悬停再点击分组以及再次点击都保持子菜单展开',()=>{
 const open=source.match(/ function openGroup\([^\n]*\{[\s\S]*?\n \}/)?.[0],binding=source.match(/   if\(branch\)\{[^\n]+/)?.[0];assert.ok(open&&binding);
 const panels=[],events=new Map();let removed=0;
 const row={attributes:{},classList:{add(){}},setAttribute(key,value){this.attributes[key]=value},addEventListener:(type,handler)=>events.set(type,handler)};
 vm.runInNewContext(stripTypeScriptTypes(open+'\n'+binding),{
  panels,branch:true,row,depth:0,node:{name:'软件工程',child:[leaf]},closeTimer:undefined,clearTimeout(){},
  dragged:undefined,contextRow:undefined,childScope:'/group',
  closePanels:depth=>{removed+=panels.splice(depth).length},renderNodes(){},positionPanel(){},
  document:{createElement:()=>({setAttribute(){},addEventListener(){}})},root:{append(){}},
 });
 events.get('pointerenter')({pointerType:'mouse'});assert.equal(panels.length,1);row.onclick();row.onclick();assert.equal(panels.length,1);assert.equal(removed,0);assert.equal(row.attributes['aria-expanded'],'true');
});

test('导航Escape捕获阶段只关闭一层并还原焦点，不触发主阅读器Escape',()=>{
 const handler=source.match(/ function onEscape\(event:KeyboardEvent\)\{[\s\S]*?\n \}/)?.[0],binding=source.match(/ document\.addEventListener\('keydown',onEscape,true\);/)?.[0];assert.ok(handler&&binding);
 let mainCalls=0,closedNavigation=0;const listeners=[{capture:false,handler:event=>{if(event.key==='Escape')mainCalls++}}],closed=[];
 const document={activeElement:null,addEventListener:(_type,handler,capture)=>listeners.push({handler,capture})};
 const outer={focus(){document.activeElement=outer}},inner={focus(){document.activeElement=inner}},leafFocus={},outside={};document.activeElement=leafFocus;
 const panels=[{trigger:outer},{trigger:inner}];
 vm.runInNewContext(stripTypeScriptTypes(handler+'\n'+binding),{
  document,panels,card:{hidden:true},contextRow:undefined,root:{contains:value=>[outer,inner,leafFocus].includes(value)},
  closePanels:depth=>{closed.push(depth);panels.splice(depth)},closeNavigation(){closedNavigation++},toggle:{focus(){document.activeElement='toggle'}},
 });
 const dispatch=()=>{const event={key:'Escape',stopped:false,preventDefault(){},stopPropagation(){this.stopped=true}};for(const listener of [...listeners].sort((a,b)=>Number(b.capture)-Number(a.capture))){listener.handler(event);if(event.stopped)break}};
 dispatch();assert.equal(document.activeElement,inner);assert.equal(panels.length,1);assert.deepEqual(closed,[1]);assert.equal(mainCalls,0);
 dispatch();assert.equal(document.activeElement,outer);assert.equal(panels.length,0);assert.deepEqual(closed,[1,0]);assert.equal(mainCalls,0);
 dispatch();assert.equal(closedNavigation,1);assert.equal(document.activeElement,'toggle');assert.equal(mainCalls,0);
 document.activeElement=outside;dispatch();assert.equal(mainCalls,1);
});

test('导航进入顶部操作组，原更多菜单保留元素与事件并移到body',()=>{
 const setup=source.match(/ const root=document\.createElement\('aside'\);[\s\S]*?(?=\n const list=)/)?.[0];assert.ok(setup);
 const originalHandler=()=>{},root={setAttribute(){}},menu={id:'reader-menu',onclick:originalHandler,parentElement:'topbar'},body={classList:{add(){}},append(...items){for(const item of items)item.parentElement=body}},actions={append(item){item.parentElement=actions}};
 vm.runInNewContext(stripTypeScriptTypes(setup),{document:{body,createElement:()=>root,querySelector:selector=>{assert.equal(selector,'.topbar-actions');return actions},getElementById:id=>{assert.equal(id,'reader-menu');return menu}}});
 assert.equal(menu.parentElement,body);assert.equal(menu.onclick,originalHandler);
 assert.equal(root.parentElement,actions);
});

test('下拉开关同步hidden与aria-expanded、互斥更多菜单，Esc回到顶部按钮',()=>{
 const close=source.match(/ function closeNavigation\(\)\{[^\n]+\}/)?.[0],open=source.match(/ function openNavigation\(focus:boolean\)\{[\s\S]*?\n \}/)?.[0];assert.ok(close&&open);
 const card={hidden:true},attrs={},classes=new Set(),menu={hidden:false},more={setAttribute:(key,value)=>attrs['more-'+key]=value};let focused=0;
 const api=vm.runInNewContext(stripTypeScriptTypes(close+'\n'+open)+';({openNavigation,closeNavigation})',{
  closeContext(){},closePanels(){},align(){},root:{classList:{add:n=>classes.add(n),remove:n=>classes.delete(n)}},card,toggle:{setAttribute:(key,value)=>attrs[key]=value},
  document:{getElementById:id=>id==='reader-menu'?menu:more},list:{querySelector:()=>({focus:()=>focused++})},status:{querySelector:()=>null},
 });
 api.openNavigation(false);assert.equal(card.hidden,false);assert.equal(attrs['aria-expanded'],'true');assert.equal(menu.hidden,true);assert.equal(attrs['more-aria-expanded'],'false');assert.equal(focused,0);
 api.openNavigation(true);assert.equal(focused,1);
 api.closeNavigation();assert.equal(card.hidden,true);assert.equal(attrs['aria-expanded'],'false');assert.equal(classes.has('is-open'),false);
 assert.match(source,/else\{closeNavigation\(\);toggle.focus\(\)\}/);
 assert.match(source,/document.addEventListener\('focusin',event=>\{if\(!root.contains\(event.target as Node\)\)closeNavigation\(\)/);
});

test('只有顶部按钮组合根分类与叶子，完整祖先链保留在名称里；无匹配时显示导航入口',()=>{
 const handler=source.match(/ function updateCurrentLabel\(\)\{[\s\S]*?\n \}/)?.[0];assert.ok(handler);
 const f=navigationFixture(),attrs={};let nodes=[{id:'01',name:'科研',desc:'',child:[{id:'01',name:'子领域',desc:'',child:[leaf]}]}],children=[];
 const currentLabel={replaceChildren:(...items)=>children=items},toggle={setAttribute:(key,value)=>attrs[key]=value,removeAttribute:key=>delete attrs[key]};
 const update=vm.runInNewContext(stripTypeScriptTypes(handler)+';updateCurrentLabel',{get nodes(){return nodes},runtime,currentProjectPath,document:{createElement:f.element},currentLabel,toggle});
 update();assert.deepEqual(children[0].children.map(e=>e.textContent),['科研','|',leaf.name]);assert.equal(attrs['aria-label'],'切换项目：科研 / 子领域 / 软件模板');assert.equal(toggle.title,'科研 / 子领域 / 软件模板');
 nodes=[leaf];update();assert.equal(children[0].textContent,leaf.name);assert.equal(children[0].children.length,0);assert.equal(attrs['aria-label'],'切换项目：软件模板');
 nodes=[];update();assert.equal(currentLabel.textContent,'docpro导航');assert.equal(attrs['aria-label'],'切换项目：docpro导航');
 assert.doesNotMatch(handler,/list\.|remove\(/);
});
