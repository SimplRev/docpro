import type {RootIcon} from './types';
export type {RootIcon} from './types';
const paths:Record<Exclude<RootIcon,'brand'>,string>={
 layout:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
 architecture:'<rect x="8" y="3" width="8" height="5" rx="1"/><rect x="2" y="16" width="8" height="5" rx="1"/><rect x="14" y="16" width="8" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
 agent:'<rect x="4" y="7" width="16" height="13" rx="3"/><path d="M12 3v4M1 12v4M23 12v4M9 16h6"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/>',
 api:'<path d="m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16"/>',
 operations:'<path d="m14 6 4 4M9 13l-6 6a2 2 0 0 0 3 3l6-6M14 4a6 6 0 0 0-6 8l4 4a6 6 0 0 0 8-6l-4 3-5-5 3-4Z"/>',
 research:'<path d="M9 3h6M10 3v6l-6 10a1.5 1.5 0 0 0 1.3 2h13.4a1.5 1.5 0 0 0 1.3-2L14 9V3M8 14h8"/><circle cx="12" cy="17" r=".7"/>',
 folder:'<path d="M3 7V5h7l2 2h9v13H3Z"/>',
 document:'<path d="M5 3h9l5 5v13H5Z M14 3v5h5 M8 12h8 M8 16h8"/>',
};

// 图标仅标识根分类，类型和品牌来自内容配置。
export function rootIcon(name:RootIcon,logo?:string,childCount?:number):string {
 if(name==='brand'&&logo)return `<img src="${logo.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))}" alt="" aria-hidden="true">`;
 if((name==='folder'||name==='brand')&&childCount!==undefined){
  const digits=String(childCount).length, width=24+Math.max(0,digits-3)*6;
  const fontSize=digits===1?12:digits===2?11:10;
  return `<svg class="counted-folder" aria-hidden="true" width="${width}" height="22" viewBox="0 0 ${width} 22"><path d="M1.5 4Q1.5 3 2.5 3H9l3 3h${width-14.5}q1 0 1 1v12q0 1-1 1h-${width-5}q-1 0-1-1Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><text x="${width/2}" y="13" text-anchor="middle" dominant-baseline="central" font-size="${fontSize}" fill="currentColor">${childCount}</text></svg>`;
 }
 const shape=paths[name==='brand'?'folder':name]||paths.folder;
 return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
}
