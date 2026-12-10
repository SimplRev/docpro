/** Metadata/search only. Markdown and attachments are served from their originals. */
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {plainDocuments} from './plain-documents.mjs';
import {inventory,pages,isReaderAsset,mime} from './content.mjs';
import {markdownSearchText} from '../src/search.ts';
import {buildPdfSearch} from './pdf-search.mjs';
import {sectionIcons} from './section-icons.mjs';

const unchanged=(id,state,previous)=>state[id]!==undefined&&state[id]===previous?.state?.[id];

export async function liveMetadata(project,{state={},previous}={}){
 let input;
 if(project.mode==='documents')input=await plainDocuments(project.source,{id:project.id,title:project.title,ignore:project.ignore||[],metadataOnly:true});
 else{
  const snapshot=await inventory(project.source),cached=new Map();
  // Configuration controls navigation and heading roles. Recompute those on
  // configuration edits; ordinary saves only reparse the changed documents.
  if(unchanged('docpro.config.json',state,previous))for(const doc of previous.payload.pages)
   if(unchanged(doc.id,state,previous))cached.set(doc.id,doc);
  input={...snapshot,docs:await pages(project.source,{snapshot,cached})};
 }
 const {config,files,aliases,docs}=input,generated={},assets={};
 // The HTTP server reads original paths; no Markdown or binary is copied to disk.
 const metadata=await Promise.all(docs.map(async({markdown,...doc})=>{
  if(doc.generated)generated[doc.id]=markdown;
  const bytes=doc.generated?Buffer.byteLength(markdown):(await fs.stat(files.get(doc.id))).size;
  return {...doc,body:{src:'live/document/'+encodeURIComponent(doc.id),bytes}};
 }));
 for(const [id,filename] of files)if(isReaderAsset(id,config)){
  const stat=await fs.stat(filename);
  assets[id]={mime:mime(filename),bytes:stat.size,url:'live/asset/'+encodeURIComponent(id)+'?v='+Math.trunc(stat.mtimeMs*1000).toString(16)};
 }
 return {payload:{config,icons:await sectionIcons(config.sections,config.documents),pages:metadata,assets,aliases,live:true,builtAt:new Date().toISOString(),search:{src:'live/search',bytes:0}},
  generated,files:Object.fromEntries(files)};
}

export async function liveSearch({pages:documents,files,generated,assets,cacheDir,state={},previous}){
 const cached=new Map((previous?.entries||[]).map(entry=>[entry.id,entry]));
 const entries=await Promise.all(documents.map(async doc=>{
  const reusable=doc.generated?generated[doc.id]===previous?.generated?.[doc.id]:unchanged(doc.id,state,previous);
  return reusable&&cached.has(doc.id)?cached.get(doc.id):{id:doc.id,text:markdownSearchText(
   doc.generated?generated[doc.id]:await fs.readFile(files[doc.id],'utf8'))};
 }));
 const pdfs=Object.entries(files).filter(([id])=>assets[id]?.mime==='application/pdf');
 const keptPdfs=new Set(pdfs.filter(([id])=>unchanged(id,state,previous)).map(([id])=>id));
 const pdf=await buildPdfSearch(pdfs.filter(([id])=>!keptPdfs.has(id)),{cacheDir});
 return [...entries,...(previous?.entries||[]).filter(entry=>keptPdfs.has(entry.assetId)),...pdf.entries];
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 // Keep stdout a single JSON response even if a dependency emits diagnostics.
 console.log=console.warn=console.error;
 try{
  let input='';for await(const part of process.stdin)input+=part;
  const request=JSON.parse(input);
  process.stdout.write(JSON.stringify(request.action==='search'?await liveSearch(request):await liveMetadata(request.project,request)));
 }catch(error){process.stderr.write(error.message+'\n');process.exitCode=1}
}
