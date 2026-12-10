import type {PrefixRule} from './types';

// 只生成阅读前缀；原文、路径与章节锚点保持不变。
export function stripTitlePrefix(text:string):string {
 return text.replace(/^\s*(?:\d+(?:\.\d+)*\s*[·_、：:]\s*|\d{1,2}-(?!\d)\s*|\d+(?:\.\d+)*[.．)）](?=\s|[\u3400-\u9fff])\s*|\d+(?:\.\d+)+\s+|[（(]\d+[）)]\s*|[一二三四五六七八九十百零〇]+[、.．]\s*)/,'');
}

export function chineseNumber(value:number):string {
 const digits=['零','一','二','三','四','五','六','七','八','九'];
 if(value<10)return digits[value];
 return (value<20?'':digits[Math.floor(value/10)])+'十'+(value%10?digits[value%10]:'');
}

export function prefixedTitle(text:string,prefix:string,heading=false):string {
 if(!prefix)return text;
 const title=stripTitlePrefix(text).trim();
 if(title===prefix||title.startsWith(prefix+' · '))return title;
 if(/^[一二三四五六七八九十]+$/.test(prefix))return prefix+'、'+title;
 if(heading&&/^\d+(?:\.\d+)*$/.test(prefix))return prefix+(prefix.includes('.')?' ':'. ')+title;
 if(!/^\d/.test(prefix)&&title.startsWith(prefix))return title;
 return prefix+' · '+title;
}

function resolvePrefix(rule:PrefixRule,title:string,counts:Map<string,number>,parent?:{rule:PrefixRule;prefix:string}):string {
 if(rule.identity)return '';
 if(rule.label)return rule.label;
 if(!rule.series)throw new Error('标题未指定内容角色或系列');
 if(rule.original)return title.match(/^\s*(\d+(?:\.\d+)*)/)?.[1]||'';
 const value=(counts.get(rule.series)||0)+1;counts.set(rule.series,value);
 if(rule.unit)return rule.unit+(rule.unit==='阶段'?chineseNumber(value):String(value).padStart(2,'0'));
 return parent?.rule.series===rule.series&&/^\d+(?:\.\d+)*$/.test(parent.prefix)?parent.prefix+'.'+value:String(value);
}

interface NavigationTitle {title:string;pageId?:string;prefixRule?:PrefixRule;children:NavigationTitle[]}
export function prefixNavigation(nodes:NavigationTitle[]):Map<string,string> {
 const prefixes=new Map<string,string>();
 const visit=(siblings:NavigationTitle[],root=false)=>{
  const counts=new Map<string,number>();
  siblings.forEach((node,index)=>{
   const prefix=root?chineseNumber(index+1):resolvePrefix(node.prefixRule||{},node.title,counts);
   node.title=prefixedTitle(node.title,prefix);if(node.pageId)prefixes.set(node.pageId,prefix);
   visit(node.children);
  });
 };
 visit(nodes,true);return prefixes;
}

export function headingPrefixes(items:{level:number;title:string;rule:PrefixRule}[]):string[] {
 const stack:{level:number;rule:PrefixRule;prefix:string;counts:Map<string,number>}[]=[],roots=new Map<string,number>();
 return items.map(({level,title,rule})=>{
  while(stack.length&&stack[stack.length-1].level>=level)stack.pop();
  const parent=stack[stack.length-1],prefix=resolvePrefix(rule,title,parent?.counts||roots,parent);
  stack.push({level,rule,prefix,counts:new Map()});return prefix;
 });
}
