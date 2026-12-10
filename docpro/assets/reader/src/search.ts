import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import tasks from 'markdown-it-task-lists';
import mark from 'markdown-it-mark';

export interface SearchSource {id:string;title:string;markdown:string;breadcrumb:string}
export interface SearchEntry extends TextSearchSource {foldedTitle:string;foldedText:string}
export interface TextSearchSource {id:string;title:string;text:string;breadcrumb:string;assetId?:string;page?:number}
/** 构建时已经去除 Markdown 标记的搜索文本，不触发正文逐页加载或重新解析。 */
export function createTextSearchIndex(sources:readonly TextSearchSource[]):SearchEntry[]{
 return sources.map(source=>({...source,foldedTitle:source.title.toLocaleLowerCase(),foldedText:source.text.toLocaleLowerCase()}));
}
// Match the reader's tokenization: https://github.com/markdown-it/markdown-it-mark
const markdown=new MarkdownIt({html:true,linkify:true}).use(footnote).use(tasks).use(mark);
type Tokens=ReturnType<typeof markdown.parse>;
const escape=(text:string)=>text.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));

function htmlText(source:string):string{
 return markdown.utils.unescapeAll(source.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<\/?(?:div|p|br|tr|li|h[1-6]|section)\b[^>]*>/gi,' ').replace(/<[^>]*>/g,''));
}
function inlineText(tokens:Tokens):string{
 let hiddenTag:string|undefined;
 return tokens.map(token=>{
  if(token.type==='html_inline'){
   const closing=token.content.match(/^<\/\s*(script|style)\s*>/i);
   if(closing&&closing[1].toLowerCase()===hiddenTag)hiddenTag=undefined;
   else if(!hiddenTag)hiddenTag=token.content.match(/^<\s*(script|style)\b/i)?.[1].toLowerCase();
   return '';
  }
  if(hiddenTag)return '';
  if(token.type==='image')return token.children?inlineText(token.children):token.content;
  if(token.type==='text'||token.type==='code_inline')return token.content;
  if(token.type==='softbreak'||token.type==='hardbreak')return ' ';
  return '';
 }).join('');
}
/** 只索引可阅读文字，不把链接地址、Markdown 标记或隐藏脚本当成命中。 */
export function markdownSearchText(source:string):string{
 return markdown.parse(source,{}).map(token=>{
  if(token.type==='inline')return inlineText(token.children||[]);
  if(token.type==='fence'||token.type==='code_block')return token.content;
  if(token.type==='html_block')return htmlText(token.content);
  return '';
 }).join(' ').replace(/\s+/gu,' ').trim();
}
export function createSearchIndex(sources:readonly SearchSource[]):SearchEntry[]{
 return sources.map(source=>{
  const text=markdownSearchText(source.markdown);
  return {id:source.id,title:source.title,text,breadcrumb:source.breadcrumb,foldedTitle:source.title.toLocaleLowerCase(),foldedText:text.toLocaleLowerCase()};
 });
}
export function searchDocuments(index:readonly SearchEntry[],query:string,limit=60):{terms:string[];total:number;matches:SearchEntry[]}{
 const terms=[...new Set(query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean))];
 if(!terms.length)return {terms,total:0,matches:[]};
 const matches=index.filter(entry=>terms.every(term=>entry.foldedTitle.includes(term)||entry.foldedText.includes(term)));
 const titleScore=(entry:SearchEntry)=>terms.filter(term=>entry.foldedTitle.includes(term)).length;
 matches.sort((a,b)=>Number(titleScore(b)===terms.length)-Number(titleScore(a)===terms.length)||titleScore(b)-titleScore(a));
 return {terms,total:matches.length,matches:matches.slice(0,Math.max(0,limit))};
}
export function searchSnippet(text:string,terms:readonly string[],length=150):string{
 const original=text.replace(/\s+/gu,' ').trim(),folded=original.toLocaleLowerCase();
 const indexes=terms.map(term=>folded.indexOf(term.toLocaleLowerCase())).filter(index=>index>=0);
 const start=indexes.length?Math.max(0,Math.min(...indexes)-34):0;
 return (start?'…':'')+original.slice(start,start+length)+(original.length>start+length?'…':'');
}
export function highlightMatches(text:string,terms:readonly string[]):string{
 const pattern=[...new Set(terms.filter(Boolean))].sort((a,b)=>b.length-a.length).map(term=>term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
 if(!pattern)return escape(text);
 let result='',start=0;
 for(const match of text.matchAll(new RegExp(pattern,'giu'))){
  result+=escape(text.slice(start,match.index))+'<mark>'+escape(match[0])+'</mark>';
  start=match.index+match[0].length;
 }
 return result+escape(text.slice(start));
}
