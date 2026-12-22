import type {Payload} from './types';

// Offline packages may keep a portable basename below the content digest.
export const binaryAssetPath=/^assets\/[a-f0-9]{64}(?:\.[a-z0-9]{1,12}|\/[\p{L}\p{N}_-][\p{L}\p{N} _().-]*\.(?:txt|csv|tsv|xlsx?|docx?|pptx?|zip))?$/iu;

function bytes(base64:string):Uint8Array<ArrayBuffer>{
 const text=atob(base64),result=new Uint8Array(text.length);
 for(let i=0;i<text.length;i++)result[i]=text.charCodeAt(i);
 return result;
}

// Script chunks work on file:// as well as HTTP; fetch would break double-click entry.
async function readChunk(src:string):Promise<Uint8Array<ArrayBuffer>>{
 if(!/^asset-chunks\/[a-f0-9]{64}\.js$/.test(src))throw Error('附件路径无效');
 const script=document.createElement('script');
 try{
  await new Promise<void>((resolve,reject)=>{
   const timer=setTimeout(()=>{script.onload=script.onerror=null;reject(Error('附件加载超时，请重试'))},30000);
   script.onload=()=>{clearTimeout(timer);resolve()};
   script.onerror=()=>{clearTimeout(timer);reject(Error('附件加载失败，请重试'))};
   script.src=new URL(src,document.baseURI).href;
   document.head.append(script);
  });
  const chunk=window.DOCPRO_ASSETS?.[src];
  if(!chunk)throw Error('附件内容缺失');
  return bytes(chunk.data);
 }finally{script.remove();if(window.DOCPRO_ASSETS)delete window.DOCPRO_ASSETS[src]}
}

export function portableName(title:string,id:string){
 const prefix=title.replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,36)||'文档';
 const name=id.split('/').pop()!.replace(/[^\p{L}\p{N}_. -]/gu,'-');
 return prefix+'-'+name;
}

export function createAssetLoader(payload:Payload):(id:string,save?:boolean)=>Promise<string|undefined>{
 const pending=new Map<string,Promise<string|undefined>>();
 const downloads=new Map<string,string>();
 return (id,save=false)=>{
  const asset=payload.assets[id];if(!asset)return Promise.resolve(undefined);
  if(save){
   if(!/\.txt$/i.test(id)||asset.saveData===undefined||!asset.url||!binaryAssetPath.test(asset.url))return Promise.reject(Error('没有随书文本'));
   let url=downloads.get(id);
   if(!url){
    const body=bytes(asset.saveData);
    if(body.length!==asset.bytes||body.length>65536)return Promise.reject(Error('随书文本不完整'));
    url=URL.createObjectURL(new Blob([body],{type:'text/plain'}));downloads.set(id,url);
   }
   return Promise.resolve(url);
  }
  // 原始资源交给浏览器按需读取；视频/PDF可直接使用HTTP Range，不预读成Blob。
  if(asset.url!==undefined){
   const live=payload.live&&asset.url.startsWith('live/asset/'+encodeURIComponent(id)+'?v=');
   if(!live&&!binaryAssetPath.test(asset.url))return Promise.reject(Error('附件路径无效'));
   return Promise.resolve(new URL(asset.url,document.baseURI).href);
  }
  let promise=pending.get(id);
  if(!promise){
   promise=(async()=>{
    const body=asset.src?await readChunk(asset.src):asset.data!==undefined?bytes(asset.data):undefined;
    if(!body)throw Error('附件内容缺失');
    return URL.createObjectURL(new Blob([body],{type:asset.mime}));
   })().catch(error=>{pending.delete(id);throw error});
   pending.set(id,promise);
  }
  return promise;
 };
}
