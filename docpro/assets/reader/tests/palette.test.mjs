import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const css=await fs.readFile(new URL('../src/reader-baseline.css',import.meta.url),'utf8');
const screen=css.match(/^:root\s*\{([^}]+)\}/)[1];
const colors=Object.fromEntries([...screen.matchAll(/--reader-([\w-]+):\s*(#[\da-f]{3,6});/gi)].map(([,name,value])=>[name,value]));
function luminance(hex){
 const value=hex.slice(1),full=value.length===3?[...value].map(c=>c+c).join(''):value;
 const rgb=full.match(/../g).map(c=>parseInt(c,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
 return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}

test('浅色纸页上的主要文字对比不低于7，次要文字与链接不低于4.5',()=>{
 for(const bg of ['background','surface','sidebar','selected','hover','focus-surface']){
  for(const [ink,min] of [['ink',7],['muted',4.5],['subtle',4.5],['blue',4.5]])
   assert.ok(contrast(colors[ink],colors[bg])>=min,`${ink}/${bg}`);
 }

 for(const bg of ['background','sidebar','focus-surface'])assert.ok(contrast(colors.focus,colors[bg])>=4.5,`focus/${bg}`);
 assert.ok(contrast(colors['heading-feedback'],colors.background)>=4.5);
});
test('链接状态与目录朱红色阶独立；章节目录不增加侧标或底纹',()=>{
 assert.match(css,/\.article a\[href\] \{[^}]*text-decoration: underline; text-decoration-color: currentColor;/);
 assert.match(css,/color: var\(--reader-link-visited\); text-decoration-color: var\(--link-ink, var\(--reader-link\)\)/);
 assert.match(css,/color: var\(--reader-link-hover\); text-decoration-color: var\(--reader-link-hover\)/);
 const current=colors['directory-current'];
 assert.ok(luminance(current)>luminance(colors['link-hover']));
 for(const bg of ['background','surface','directory-current-bg'])assert.ok(contrast(current,colors[bg])>=4.5,bg);
 assert.match(css,/\.outline-link.active \{ color: var\(--reader-directory-current\); font-weight: 600; \}/);
 assert.match(css,/\.tree-row:has\(> \.doc-link.active\) \{ background: var\(--reader-directory-current-bg\); \}/);
 assert.doesNotMatch(css,/\.tree-row:has\(> \.doc-link.active\) \{[^}]*box-shadow/);
 assert.match(css,/\.article li::marker \{ color: var\(--reader-muted\);/);
});
test('正文链接三种颜色在纸页及暖色底上至少达到 4.5 对比度',()=>{
 assert.ok(luminance(colors.link)>luminance(colors['accent-line']));
 assert.ok(contrast(colors.link,colors.background)>=4.5);
 for(const bg of ['table-head','inline-mark-bg','background']){
  for(const state of ['link-on-tint','link-visited','link-hover'])assert.ok(contrast(colors[state],colors[bg])>=4.5,state+'/'+bg);
 }
});
test('目录滑块默认隐藏，整栏悬停时浅金、滑槽交互时深金',async()=>{
 const style=await fs.readFile(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(style,/\.scroll-indicator\[data-scrollable="true"\]::before \{ opacity: var\(--thumb-visible, 0\)/);
 assert.ok(style.includes('--thumb-ink: var(--reader-scroll-light-rgb)'));
 assert.match(style,/\.sidebar:hover > \.sidebar-scroll-indicator,\s*\.outline:hover > \.outline-scroll-indicator \{ --thumb-visible: 1;/);
 assert.match(style,/:is\(\.sidebar-scroll-indicator, \.outline-scroll-indicator\):is\(:hover, :focus-visible, \[data-dragging\]\) \{\s*--thumb-visible: 1;\s*--thumb-ink: var\(--reader-scroll-dark-rgb\);/);
 assert.match(style,/\.document-scroll-indicator \{\s*--thumb-ink: var\(--reader-scroll-dark-rgb\);\s*--thumb-visible: 1/);
 assert.ok(style.includes('.document-scroll-indicator:is(:hover, :focus-visible, [data-dragging]) { --thumb-ink: var(--reader-scroll-light-rgb)'));
});
test('表身不铺色，表头、高亮与行内代码底色区分且保持文字对比',()=>{
 for(const bg of ['table-head','inline-mark-bg'])assert.ok(contrast(colors.ink,colors[bg])>=7,bg);
 assert.ok(contrast(colors['inline-code'],colors['inline-code-bg'])>=4.5);
 assert.doesNotMatch(css,/\.article td \{[^}]*background:/);
 assert.equal(new Set(['table-head','inline-mark-bg','inline-code-bg'].map(bg=>colors[bg])).size,3);
});
