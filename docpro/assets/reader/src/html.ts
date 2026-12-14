export const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const routeURL=(id:string,anchor='')=>'#/'+encodeURIComponent(id)+(anchor?'/'+encodeURIComponent(anchor):'');
