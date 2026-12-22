import fs from 'node:fs';
import path from 'node:path';

export function inspect(root, id) {
  let file = root;
  for (const part of id.split('/')) {
    if (!part || part === '.' || part === '..' || /[\\:\0]/.test(part)) throw Error('越界 '+id);
    file = path.join(file, part);
    const stat = fs.lstatSync(file, {throwIfNoEntry:false});
    if (!stat) return null;
    if (stat.isSymbolicLink()) throw Error('符号链接 '+id);
    if (file === path.join(root,id) && (!stat.isFile() || stat.nlink !== 1)) throw Error('非独立文件 '+id);
  }
  return file;
}

export function read(root, id) {
  const file = inspect(root,id);
  if (!file) throw Error('文件不存在 '+id);
  return new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(file));
}
