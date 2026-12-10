import test from 'node:test';
import assert from 'node:assert/strict';
import {treeBulkAction,applyTreeBulkAction} from '../src/navigation.ts';

const leaf={id:'note',children:[]},nested={id:'inner',children:[leaf]},a={id:'a',children:[nested]},b={id:'b',children:[leaf]};
const roots=[a,b],nodes=[a,nested,b,leaf];

test('局部展开时全收起，再一次展开所有层；叶子不计入展开状态',()=>{
 const expanded=new Set(['a']);
 assert.equal(treeBulkAction(roots,expanded),'collapse');
 applyTreeBulkAction('collapse',nodes,expanded);
 assert.equal(expanded.size,0);
 assert.equal(treeBulkAction(roots,expanded),'expand');
 applyTreeBulkAction('expand',nodes,expanded);
 assert.deepEqual([...expanded],['a','inner','b']);
 assert.equal(treeBulkAction(roots,expanded),'collapse');
});
test('父目录折叠时，隐藏子项的旧状态不让按钮误显示收起全部',()=>{
 assert.equal(treeBulkAction(roots,new Set(['inner'])),'expand');
});
test('空目录树、纯叶子不提供整体展开操作',()=>{
 assert.equal(treeBulkAction([],new Set()),undefined);
 assert.equal(treeBulkAction([leaf],new Set([leaf.id])),undefined);
});
