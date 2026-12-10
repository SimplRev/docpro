// Server/build only: the browser never imports @tabler/icons or its full index.
import {readFile} from 'node:fs/promises';

export async function sectionIcons(sections=[],documents={}){
 const names=new Set();
 for(const section of sections){
  if(section.showChildrenAtRoot!==true){names.add(section.icon);continue}
  const prefix='content/'+section.id+'/';
  for(const [id,role] of Object.entries(documents)){
   if(role.icon&&!role.parent&&id.startsWith(prefix)&&!id.slice(prefix.length).replace(/\/$/,'').includes('/'))names.add(role.icon);
  }
 }
 const icons={};
 await Promise.all([...names].map(async key=>{
  if(typeof key!=='string')return;
  const match=/^tabler:(?:(filled)\/)?([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(key);
  if(!match)return;
  try{
   const url=new URL(import.meta.resolve(`@tabler/icons/${match[1]||'outline'}/${match[2]}.svg`));
   icons[key]=await readFile(url,'base64');
  }catch(error){if(error.code!=='ENOENT')throw error}
 }));
 return icons;
}
