export interface Box {left:number;right:number;top:number;bottom:number}
export interface Point {x:number;y:number}
const clamp=(n:number,min:number,max:number)=>Math.min(Math.max(n,min),max);

// 多行链接取实际指向的行。键盘选取视口内第一行。
export function linkLine(lines:Box[],view:Box,point?:Point){
 const visible=lines.filter(r=>r.bottom>view.top&&r.top<view.bottom&&r.right>view.left&&r.left<view.right);
 return point?visible.find(r=>point.y>=r.top&&point.y<=r.bottom)??visible[0]:visible[0];
}

export function placePreview(view:Box,column:Box,line:Box,width:number,height:number){
 const gap=10,left=view.left+12,right=view.right-12,top=view.top+12,bottom=view.bottom-12;
 const below=bottom-line.bottom-gap,above=line.top-top-gap;
 const x=clamp(line.left-20,left,right-width);
 // 近侧有真正的页边空白时，顺着正文摆放。不要为了靠边横跨整段文字。
 const marginRight=right-column.right>=width+gap&&column.right-line.right<110;
 const marginLeft=column.left-left>=width+gap&&line.left-column.left<110;
 if(marginRight||marginLeft){
  return {left:marginRight?column.right+gap:column.left-width-gap,
   top:clamp(line.top-24,top,bottom-height),maxHeight:bottom-top};
 }
 const down=below>=height||below>=above;
 const available=down?below:above;
 if(available<100)return;
 return {left:x,top:down?line.bottom+gap:line.top-gap-Math.min(height,available),maxHeight:available};
}

// 指针斜向穿过链接与浮窗间的空隙时，延长离开宽限，不遮挡下方的其他链接。
export function crossingGap(line:Box,box:Box,p:Point){
 const within=(v:number,a:number,b:number)=>v>=Math.min(a,b)-1&&v<=Math.max(a,b)+1;
 if(box.top>=line.bottom||box.bottom<=line.top){
  return within(p.x,Math.min(line.left,box.left),Math.max(line.right,box.right))&&
   (box.top>=line.bottom?within(p.y,line.bottom,box.top):within(p.y,box.bottom,line.top));
 }
 return within(p.y,Math.min(line.top,box.top),Math.max(line.bottom,box.bottom))&&
  (box.left>=line.right?within(p.x,line.right,box.left):within(p.x,box.right,line.left));
}
