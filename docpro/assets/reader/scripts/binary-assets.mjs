import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import {binaryAssetPath} from '../src/assets.ts';
export {binaryAssetPath};

export async function fileDigest(filename){
 const hash=crypto.createHash('sha256');let bytes=0;
 for await(const chunk of fs.createReadStream(filename)){hash.update(chunk);bytes+=chunk.length}
 return {hash:hash.digest('hex'),bytes};
}

export function assetFilename(hash,filename,named=false){
 const basename=path.basename(filename);
 if(named&&binaryAssetPath.test('assets/'+hash+'/'+basename)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(basename))return hash+'/'+basename;
 const extension=path.extname(filename).toLowerCase();
 return hash+(/^\.[a-z0-9]{1,12}$/.test(extension)?extension:'.bin');
}
