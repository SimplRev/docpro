import test from 'node:test';
import assert from 'node:assert/strict';
import {stripTitlePrefix, chineseNumber, prefixedTitle, prefixNavigation, headingPrefixes} from '../src/numbering.ts';

const heading=(level,title,rule)=>({level,title,rule});
const leaf=(pageId,title,prefixRule)=>({pageId,title,prefixRule,children:[]});

test('仅剥明确旧序号，保护日期、版本和语义下划线', () => {
  for(const [source,expected] of [
    ['01_业务与需求','业务与需求'],
    ['1.2_系统管理','系统管理'],
    ['01-业务与需求','业务与需求'],
    ['1.2 Linux系统管理','Linux系统管理'],
    ['1. 基础操作','基础操作'],
    ['01 · 业务与需求','业务与需求'],
    ['一、业务与需求','业务与需求'],
    ['二、接口与集成','接口与集成'],
    ['2026-09-08 历史统计','2026-09-08 历史统计'],
    ['DevOps_SRE_学习大纲','DevOps_SRE_学习大纲'],
    ['API_Key_约定','API_Key_约定'],
    ['MySQL 8.4','MySQL 8.4'],
    ['3.11版本兼容','3.11版本兼容'],
    ['',''],
  ])assert.equal(stripTitlePrefix(source),expected,source);
});

test('中文根序号支持一至十及十位组合', () => {
  for(const [value,expected] of [[0,'零'],[1,'一'],[8,'八'],[10,'十'],[11,'十一'],[20,'二十'],[21,'二十一'],[99,'九十九']]){
    assert.equal(chineseNumber(value),expected);
  }
});

test('根、语义和章节前缀各用对应格式，已含前缀不重复', () => {
  assert.equal(prefixedTitle('01_业务与需求','一'),'一、业务与需求');
  assert.equal(prefixedTitle('一、业务与需求','一'),'一、业务与需求');
  assert.equal(prefixedTitle('业务资料表','主机'),'主机 · 业务资料表');
  assert.equal(prefixedTitle('主机 · 业务资料表','主机'),'主机 · 业务资料表');
  assert.equal(prefixedTitle('公钥','公钥'),'公钥');
  assert.equal(prefixedTitle('公钥','公钥',true),'公钥');
  assert.equal(prefixedTitle('存储与目录','存储'),'存储与目录');
  assert.equal(prefixedTitle('实践项目建议','实践',true),'实践项目建议');
  assert.equal(prefixedTitle('9. 接入信息','1',true),'1. 接入信息');
  assert.equal(prefixedTitle('9.2 SSH','1.2',true),'1.2 SSH');
  assert.equal(prefixedTitle('资料入口','1'),'1 · 资料入口');
  assert.equal(prefixedTitle('2026-09-08 历史统计',''),'2026-09-08 历史统计');
  assert.equal(prefixedTitle('DevOps_SRE_学习大纲','参考'),'参考 · DevOps_SRE_学习大纲');
});

test('根目录一二起，子目录只按显式语义或同系列编号', () => {
  const children=[
    leaf('hosts','业务资料表',{label:'主机'}),
    leaf('install-1','接入信息',{series:'install'}),
    leaf('reference','补充材料',{label:'参考'}),
    leaf('cleanup-1','查看目标',{series:'cleanup'}),
    leaf('install-2','配置账号',{series:'install'}),
    leaf('cleanup-2','归档结果',{series:'cleanup'}),
  ];
  const roots=[
    {title:'01-业务与需求',pageId:'assets',children},
    {title:'02-接口与集成',pageId:'network',children:[]},
  ];
  const first=roots[0],reference=children[2];
  const prefixes=prefixNavigation(roots);
  assert.deepEqual([...prefixes],[
    ['assets','一'],['hosts','主机'],['install-1','1'],['reference','参考'],
    ['cleanup-1','1'],['install-2','2'],['cleanup-2','2'],['network','二'],
  ]);
  assert.equal(roots[0],first);
  assert.equal(children[2],reference);
  assert.equal(roots[0].title,'一、业务与需求');
  assert.equal(roots[1].title,'二、接口与集成');
  assert.equal(children[0].title,'主机 · 业务资料表');
  assert.equal(children[2].title,'参考 · 补充材料');
  assert.equal(children[4].title,'2 · 配置账号');
  const once=JSON.stringify(roots);
  assert.deepEqual([...prefixNavigation(roots)],[...prefixes]);
  assert.equal(JSON.stringify(roots),once);
});

test('系列单元可用阶段和案例，不同系列互不占号', () => {
  const roots=[{title:'开发说明',pageId:'tutorial',children:[
    leaf('phase-1','基础',{series:'learning',unit:'阶段'}),
    leaf('case-1','日志突停',{series:'incidents',unit:'案例'}),
    leaf('note','其他记录',{label:'记录'}),
    leaf('phase-2','进阶',{series:'learning',unit:'阶段'}),
    leaf('case-2','显存错误',{series:'incidents',unit:'案例'}),
  ]}];
  const prefixes=prefixNavigation(roots);
  assert.deepEqual([...prefixes.values()],['一','阶段一','案例01','记录','阶段二','案例02']);
  assert.equal(roots[0].children[0].title,'阶段一 · 基础');
  assert.equal(roots[0].children[4].title,'案例02 · 显存错误');
});

test('章节只有同系列才衔接，辅助标题不占号，各系列独立从1开始', () => {
  const items=[
    heading(2,'完成标准',{label:'标准'}),
    heading(2,'接入信息',{series:'install'}),
    heading(3,'地址',{series:'install'}),
    heading(3,'补充约束',{label:'约束'}),
    heading(3,'账号',{series:'install'}),
    heading(2,'历史记录',{label:'记录'}),
    heading(2,'工具环境',{series:'install'}),
    heading(2,'撤销授权',{series:'remove'}),
    heading(2,'存储采集',{series:'install'}),
    heading(2,'归档结果',{series:'remove'}),
  ];
  assert.deepEqual(headingPrefixes(items),['标准','1','1.1','约束','1.2','记录','2','1','3','2']);
});

test('原标题保留N.M序号，身份标题保留日期且不占系列编号', () => {
  const items=[
    heading(2,'3.2 部署',{series:'original',original:true}),
    heading(3,'3.2.1 目标',{series:'original',original:true}),
    heading(2,'2026-09-08 历史统计',{identity:true}),
    heading(2,'开始',{series:'new-flow'}),
    heading(2,'补充',{label:'参考'}),
    heading(2,'结束',{series:'new-flow'}),
  ];
  assert.deepEqual(headingPrefixes(items),['3.2','3.2.1','','1','参考','2']);
  assert.equal(prefixedTitle(items[0].title,'3.2',true),'3.2 部署');
  assert.equal(prefixedTitle(items[2].title,'',true),items[2].title);
  assert.deepEqual(headingPrefixes([]),[]);
});

test('子目录或章节缺少内容角色/系列时直接报错，不再兜底自动编号', () => {
  assert.throws(()=>prefixNavigation([{title:'根',children:[{title:'未知子页',children:[]}]}]),/未指定内容角色或系列/);
  assert.throws(()=>headingPrefixes([heading(2,'未知章节',{})]),/未指定内容角色或系列/);
  assert.throws(()=>headingPrefixes([{level:2,title:'未提供规则'}]));
});

test('没有索引页的业务案例目录保留名称并能生成嵌套导航', () => {
  const nodes = [{title: '业务案例', children: [{title: '客诉与8D', prefixRule: {identity: true}, children: [{title: '案例_001', pageId: 'content/03-业务案例/客诉与8D/案例_001.md', prefixRule: {identity: true}, children: []}]}]}];
  const prefixes = prefixNavigation(nodes);
  assert.equal(nodes[0].children[0].title, '客诉与8D');
  assert.equal(prefixes.get('content/03-业务案例/客诉与8D/案例_001.md'), '');
});
