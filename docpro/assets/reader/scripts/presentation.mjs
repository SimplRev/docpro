import MarkdownIt from 'markdown-it';
const markdown=new MarkdownIt({html:true});

export function sourceHeadings(source){
 const tokens=markdown.parse(source,{}),headings=[];
 for(let index=0;index<tokens.length;index++)if(tokens[index].type==='heading_open'&&tokens[index].tag!=='h1')headings.push({level:Number(tokens[index].tag.slice(1)),title:tokens[index+1].content});
 return headings;
}

export function validatePresentation(id,source,policy){
 const entry=policy[id],headings=sourceHeadings(source);
 if(!entry?.nav||!Array.isArray(entry.headings)||entry.headings.length!==headings.length)throw new Error('显示规则缺失或标题数量改变：'+id);
 const validate=(rule,title)=>{
  const modes=Number(Boolean(rule?.label))+Number(Boolean(rule?.series))+Number(rule?.identity===true);
  if(modes!==1)throw new Error('内容前缀未明确分类：'+id);
  if(rule.identity&&!/^\d{4}-\d{2}-\d{2}\s/.test(title))throw new Error('保留前缀缺少明确日期：'+id);
  if(rule.series&&/^(?:\d+(?:\.\d+)*[.、\s]*)?(?:补充|其他|附录)/.test(title))throw new Error('旁支标题不能加入数字系列：'+id);
  if(rule.original&&(!rule.series||!/^\d+(?:\.\d+)*\s/.test(title)))throw new Error('原序号规则与源标题不符：'+id);
 };
 validate(entry.nav,entry.displayTitle||'');
 headings.forEach((heading,index)=>{
  const rule=entry.headings[index];
  if(rule.title!==heading.title)throw new Error('显示规则与源标题不符：'+id+' #'+(index+1));
  validate(rule,heading.title);
 });
 return entry;
}
