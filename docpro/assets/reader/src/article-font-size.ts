const key='docpro:article-font-size',base=16,min=12,max=24;

export function bindArticleFontSize(group:HTMLElement,article:HTMLElement,onResize:()=>void,step:(apply:()=>void)=>void){
 const smaller=group.querySelector<HTMLButtonElement>('#font-smaller')!;
 const reset=group.querySelector<HTMLButtonElement>('#font-reset')!;
 const larger=group.querySelector<HTMLButtonElement>('#font-larger')!;
 const status=group.querySelector<HTMLElement>('[role="status"]')!;
 const view=article.ownerDocument.defaultView!;
 const target=base+'px';
 reset.textContent=target;
 reset.setAttribute('aria-label','恢复字号到 '+target);
 let size=base;
 try{
  const saved=Number(view.localStorage.getItem(key));
  if(Number.isInteger(saved)&&saved>=min&&saved<=max)size=saved;
 }catch{/* 禁用本地存储时仍可调整当前页面。 */}

 function render(){
  article.style.setProperty('--article-size',size+'px');
  article.style.setProperty('--article-scale',String(size/base));
  smaller.disabled=size===min;
  larger.disabled=size===max;
  reset.title='恢复字号到 '+target+'（当前 '+size+'px）';
  status.textContent='正文字号 '+size+' 像素';
 }
 function restore(next:number){
  if(!Number.isInteger(next)||next===size||next<min||next>max)return;
  size=next;
  render();
  try{
   if(size===base)view.localStorage.removeItem(key);
   else view.localStorage.setItem(key,String(size));
  }catch{/* 仅当前页生效。 */}
  onResize();
 }
 function change(next:number){
  if(next!==size&&next>=min&&next<=max)step(()=>restore(next));
 }
 // 鼠标点按不抢焦点，移出后悬浮菜单仍能收起；键盘操作保留焦点。
 group.onmousedown=event=>event.preventDefault();
 smaller.onclick=()=>change(size-1);
 reset.onclick=()=>change(base);
 larger.onclick=()=>change(size+1);
 render();
 return {get size(){return size},restore};
}
