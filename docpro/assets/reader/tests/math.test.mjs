import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import {installMath} from '../src/math.ts';

const md=installMath(new MarkdownIt({html:true}));
const render=source=>md.render(source);
const formulas=source=>render(source).match(/class="katex"/g)?.length||0;

test('四种定界符都渲染为可访问的 KaTeX HTML 和 MathML',()=>{
 for(const source of ['$x^2$','$$x^2$$',String.raw`\(x^2\)`,String.raw`\[x^2\]`]){
  const html=render(source);
  assert.equal(formulas(source),1,source);
  assert.match(html,/<math\b/);assert.match(html,/<annotation encoding="application\/x-tex">x\^2<\/annotation>/);
 }
});

test('多行独立公式保留 LaTeX 的换行、下标与矩阵，不被 Markdown 强调解析',()=>{
 for(const [open,close] of [['$$','$$'],['\\[','\\]']]){
  const html=render(`${open}\n\\begin{aligned}\nx_i &= a_b \\\\\ny_i &= c_d\n\\end{aligned}\n${close}\n\n后文`);
  assert.match(html,/class="katex-display"/);assert.match(html,/class="mtable"/);
  assert.doesNotMatch(html,/<em>/);assert.match(html,/<p>后文<\/p>/);
 }
});

test('公式与普通段落、列表、引用和表格可以相邻',()=>{
 const source='正文 $x_i$。\n\n- 列表 \\(y_i\\)\n\n> 引用 $z_i$\n\n| 变量 | 值 |\n| --- | --- |\n| $a$ | $b$ |\n\n$$c_i$$';
 assert.equal(formulas(source),6);
 const html=render(source);assert.match(html,/<ul>/);assert.match(html,/<blockquote>/);assert.match(html,/<table>/);
});

test('行内代码、反引号和波浪线代码围栏、缩进代码保持原样',()=>{
 const source=['`$x$` 与 `\\(y\\)`','','```tex','$$x$$','\\[y\\]','```','','~~~tex','$z$','~~~','','    $w$'].join('\n');
 assert.equal(formulas(source),0);assert.match(render(source),/<code>\$x\$<\/code>/);
});

test('反引号代码里的定界符不会吞掉后面的公式',()=>{
 assert.equal(formulas('`$not-math$` 然后 $x$'),1);
 assert.equal(formulas('``示例 `\\(not-math\\)` `` 后面 \\(y\\)'),1);
});

test('转义的美元和反斜杠括号不是公式',()=>{
 const source=String.raw`价格 \$20；示例 \\(x\\) 与 \\[y\\]`;
 assert.equal(formulas(source),0);
});

test('常见美元金额与含空格的成对美元不会误判为公式',()=>{
 for(const source of ['$20','$20 and $30','价格 $5.00，折后 $4.00。','$ x $','$$'])assert.equal(formulas(source),0,source);
 assert.equal(formulas('价格 $20，公式 $x$。'),1);
});

test('数字开头的真实数学表达式仍然可用',()=>{
 assert.equal(formulas('$2x$ 与 $2 + 2$ 与 $123$'),3);
});

test('公式中的转义美元不提前闭合',()=>{
 const html=render(String.raw`$x + \$5$`);
 assert.equal(formulas(String.raw`$x + \$5$`),1);
 assert.match(html,/x \+ \\\$5/);
});

test('没有闭合的定界符保持为文字，不让后续段落被吞掉',()=>{
 for(const source of ['$x','$$\nx','\\(x','\\[\nx']){
  const html=render(`${source}\n\n普通后文`);assert.equal(formulas(source),0);assert.match(html,/<p>普通后文<\/p>/);
 }
});

test('无效 LaTeX 显示原公式错误提示，其余 Markdown 继续渲染',()=>{
 const html=render(String.raw`$\frac{1}{$ 后文 **仍然可读**`);
 assert.match(html,/katex-error/);assert.match(html,/\\frac/);assert.match(html,/<strong>仍然可读<\/strong>/);
 assert.match(render(String.raw`$\definitelyUnknown{broken}$`),/definitelyUnknown/);
});

test('同一段落中的行间定界符不误吞相邻文字',()=>{
 const html=render('前文 $$x$$ 后文 \\[y\\]。');
 assert.equal(formulas('前文 $$x$$ 后文 \\[y\\]。'),2);assert.match(html,/前文 /);assert.match(html,/后文 /);
});

test('同段跨行内联公式使用原有定界符，不跨越空行或吃掉后文',()=>{
 for(const [open,close] of [['$','$'],['\\(','\\)']]){
  const source='前文 '+open+String.raw`\textcolor{blue}{\mathrm{KL}\left(q(z\mid x)`+'\n\t'+String.raw`\|p(z)\right)}`+close+' **后文**';
  const html=render(source);
  assert.equal(formulas(source),1);assert.doesNotMatch(html,/katex-error|katex-display/);
  assert.match(html,/<strong>后文<\/strong>/);assert.match(html,/color:blue/);
  assert.equal(formulas(open+'x\n\n后段 y'+close),0);
 }
});

test('未括起的粗体下标或上标可排版，不丢失颜色、分组和多行结构',()=>{
 const source=['$$',String.raw`\begin{aligned} p_\boldsymbol{\theta}(Z)&=\textcolor{red}{\underbrace{x}_{\text{重构项}}}\\`,String.raw`q^\boldsymbol{{\varphi}}(Z)&=\textcolor{blue}{y}\end{aligned}`,'$$'].join('\n');
 const html=render(source);
 assert.doesNotMatch(html,/katex-error/);assert.match(html,/class="katex-display"/);
 assert.equal((html.match(/<mtr>/g)||[]).length,2);
 assert.match(html,/color:red/);assert.match(html,/color:blue/);assert.match(html,/重构项/);
});

test('flalign 的外层兼容常用对齐环境，保留嵌套 cases 及星号的无编号语义',()=>{
 for(const star of ['','*']){
  const source='$'+'$\n'+String.raw`\begin{flalign`+star+String.raw`}&\text{要素}\quad\begin{cases}A&x\\B&y\end{cases}&\\ &\color{red} z\end{flalign`+star+'}\n$$';
  const html=render(source);
  assert.doesNotMatch(html,/katex-error/);assert.match(html,/katex-display fleqn/);
  assert.equal((html.match(/<mtable\b/g)||[]).length,2);
  assert.match(html,/color:red/);if(star)assert.doesNotMatch(html,/class="tag"/);
 }
});

test('兼容不了的公式仍保留原文而不是显示改写后的报错',()=>{
 const source=String.raw`$$p_\boldsymbol{\theta}\frac{1}{$$`;
 const html=render(source);
 assert.match(html,/class="katex-error"/);
 assert.ok(html.includes(String.raw`p_\boldsymbol{\theta}`));
});
