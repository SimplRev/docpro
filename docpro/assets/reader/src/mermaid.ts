import DOMPurify from 'dompurify';
import katex from 'katex';
import {forgetTextWidths,PeleError,renderAsync,type MathMarkup} from 'pele/lazy';

// 与 Orca 的图表预览保持相同的字宽测量、输入上限和图形资源策略。
const options={
 fontFamily:"-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
 fontFamilyMono:"ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
 maxEdges:500,limit:100_000,images:false
};
let draws=0;

// 节点布局需要公式的实际尺寸。测量只在有公式的图上发生。
function mathLabel(tex:string,size:number):MathMarkup|null{
 if(typeof MathMLElement==='undefined')return null;
 const probe=document.createElement('div');
 probe.style.cssText=`position:absolute;visibility:hidden;left:-10000px;top:0;white-space:nowrap;font-size:${size}px`;
 try{
  probe.innerHTML=katex.renderToString(tex,{output:'mathml',displayMode:true,trust:false,throwOnError:true});
  const math=probe.querySelector('math');
  if(!math)return null;
  math.querySelector('annotation')?.remove();
  document.body.append(probe);
  const {width,height}=math.getBoundingClientRect();
  return {html:math.outerHTML,width,height};
 }catch{return null}
 finally{probe.remove()}
}

/** null 只代表语法兼容需求。超限、加载失败等不交给第二个解析器。 */
export async function drawPele(code:string,idPrefix:string):Promise<string|null>{
 if(code.length>options.limit)throw new RangeError('图表源码过长');
 if(++draws%500===0)forgetTextWidths();
 try{
  const result=await renderAsync(code,{...options,idPrefix,math:code.includes('$$')?mathLabel:undefined});
  return result.svg;
 }catch(error){
  if(error instanceof PeleError&&(error.code==='unsupported-diagram'||error.code==='syntax'))return null;
  throw error;
 }
}

export async function renderMermaid(code:string,id:string,isCurrent:()=>boolean){
 const svg=await drawPele(code,id);
 if(!isCurrent())return;
 if(svg!==null){
  // 仅公式需要 foreignObject 承载 MathML。保留 SVG 内部的样式变量和箭头。
  const clean=DOMPurify.sanitize(svg,{
   USE_PROFILES:{html:true,svg:true,mathMl:true},
   FORBID_TAGS:'style image img form input button select textarea datalist option optgroup fieldset legend label output'.split(' '),
   ADD_TAGS:['foreignobject'],HTML_INTEGRATION_POINTS:{foreignobject:true}
  });
  if(!clean)throw new Error('图表为空');
  return {svg:clean,bindFunctions:undefined};
 }
 const {default:mermaid}=await import('mermaid');
 if(!isCurrent())return;
 mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,theme:'neutral',fontFamily:'system-ui, sans-serif'});
 return mermaid.render(id,code);
}
