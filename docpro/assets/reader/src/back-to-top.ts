// 独立回顶控件只操作正文滚动容器，不导航、不改变阅读记录的文档或查询。
export function bindBackToTop(button:HTMLButtonElement,scroller:HTMLElement,article:HTMLElement){
 const update=()=>{
  const atTop=scroller.scrollTop<=0;
  if(atTop&&button.ownerDocument.activeElement===button)article.focus({preventScroll:true});
  button.hidden=atTop;
 };
 button.onclick=()=>{
  article.focus({preventScroll:true});
  const reduced=button.ownerDocument.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches;
  scroller.scrollTo({top:0,behavior:reduced?'instant':'smooth'});
  update();
 };
 scroller.addEventListener('scroll',update,{passive:true});
 update();
 return update;
}
