import type {MarkdownIt} from 'markdown-it';
import katex from 'katex';

const escaped = (source:string, position:number) => {
 let slashes=0;for(let i=position-1;i>=0&&source[i]==='\\';i--)slashes++;
 return slashes%2===1;
};
const closingAt = (source:string, delimiter:string, from:number) => {
 let position=source.indexOf(delimiter,from);
 while(position>=0&&escaped(source,position))position=source.indexOf(delimiter,position+delimiter.length);
 return position;
};

// 只补全紧跟上下标的粗体命令参数，不改已经分组的写法、转义或注释。
function groupBoldScripts(tex:string):string{
 const scripts=/\\verb\*?(\S).*?\1|\\[\s\S]|%[^\n]*|([_^]\s*)(\\boldsymbol\s*\{)/g;
 const braces=/\\[\s\S]|%[^\n]*|[{}]/g;
 let result='',from=0;
 for(let match; (match=scripts.exec(tex));){
  if(!match[2])continue;
  braces.lastIndex=scripts.lastIndex;
  let depth=1;
  for(let part; (part=braces.exec(tex));){
   if(part[0]==='{')depth++;
   if(part[0]==='}'&&--depth===0)break;
  }
  if(depth)break;
  const start=match.index+match[2].length,end=braces.lastIndex;
  result+=tex.slice(from,start)+'{'+tex.slice(start,end)+'}';
  from=scripts.lastIndex=end;
 }
 return result+tex.slice(from);
}

function renderFormula(tex:string,displayMode:boolean):string{
 const options={displayMode,strict:'ignore' as const};
 try{return katex.renderToString(tex,options)}
 catch(error){
  if(!(error instanceof katex.ParseError))throw error;
  // KaTeX 没有 flalign；用 align 保留列与行，用 fleqn 让公式靠左。
  const flalign=displayMode?/^\\begin\s*\{flalign(\*?)\}([\s\S]*)\\end\s*\{flalign\1\}$/.exec(tex):null;
  const compatible=groupBoldScripts(flalign?'\\begin{align'+flalign[1]+'}'+flalign[2]+'\\end{align'+flalign[1]+'}':tex);
  if(compatible!==tex){
   try{return katex.renderToString(compatible,{...options,fleqn:!!flalign})}
   catch(retryError){if(!(retryError instanceof katex.ParseError))throw retryError}
  }
  return katex.renderToString(tex,{...options,throwOnError:false});
 }
}

/** Parse before Markdown escapes consume \( and \[; code tokens retain their own syntax. */
export function installMath(md:MarkdownIt):MarkdownIt {
 md.inline.ruler.before('escape','docpro_math',(state,silent)=>{
  const start=state.pos,source=state.src;
  const opener=source.startsWith('$$',start)?'$$':source.startsWith('\\[',start)?'\\[':source.startsWith('\\(',start)?'\\(':source[start]==='$'?'$':'';
  if(!opener||escaped(source,start))return false;
  const closer=opener==='\\['?'\\]':opener==='\\('?'\\)':opener;
  const display=opener==='$$'||opener==='\\[';
  const from=start+opener.length;
  if(opener==='$'&&(/\s/.test(source[from]||' ')||source[start-1]==='$'))return false;
  const end=closingAt(source,closer,from);
  // Stop at an invalid closing dollar rather than swallowing a later real formula.
  if(opener==='$'&&end>=0&&(/\s/.test(source[end-1]||' ')||/\d/.test(source[end+1]||'')||source[end+1]==='$'||source[end-1]==='$'))return false;
  if(end<0||end+closer.length>state.posMax)return false;
  const content=source.slice(from,end);
  if(!content.trim())return false;
  if(!silent){const token=state.push(display?'math_display':'math_inline','math',0);token.content=content.trim();token.markup=opener;}
  state.pos=end+closer.length;return true;
 });
 md.block.ruler.before('fence','docpro_math_block',(state,startLine,endLine,silent)=>{
  if(state.sCount[startLine]-state.blkIndent>=4)return false;
  const first=state.src.slice(state.bMarks[startLine]+state.tShift[startLine],state.eMarks[startLine]);
  const opener=first.startsWith('$$')?'$$':first.startsWith('\\[')?'\\[':'';
  if(!opener)return false;
  const closer=opener==='$$'?'$$':'\\]',parts:string[]=[];
  for(let line=startLine;line<endLine;line++){
   const value=line===startLine?first.slice(opener.length):state.src.slice(state.bMarks[line]+state.tShift[line],state.eMarks[line]);
   const end=closingAt(value,closer,0);
   if(end>=0){
    if(value.slice(end+closer.length).trim())return false;
    parts.push(value.slice(0,end));const content=parts.join('\n').trim();
    if(!content)return false;
    if(silent)return true;
    const token=state.push('math_block','math',0);token.block=true;token.content=content;token.markup=opener;token.map=[startLine,line+1];
    state.line=line+1;return true;
   }
   parts.push(value);
  }
  return false;
 },{alt:['paragraph','reference','blockquote','list']});
 for(const kind of ['math_inline','math_display','math_block'])md.renderer.rules[kind]=(tokens,index)=>renderFormula(tokens[index].content,kind!=='math_inline')+(kind==='math_block'?'\n':'');
 return md;
}
