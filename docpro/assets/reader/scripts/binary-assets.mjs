import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const binaryAssetPath=/^assets\/[a-f0-9]{64}(?:\.[a-z0-9]{1,12})?$/;

export async function fileDigest(filename){
 const hash=crypto.createHash('sha256');let bytes=0;
 for await(const chunk of fs.createReadStream(filename)){hash.update(chunk);bytes+=chunk.length}
 return {hash:hash.digest('hex'),bytes};
}

export function assetFilename(hash,filename){
 const extension=path.extname(filename).toLowerCase();
 return hash+(/^\.[a-z0-9]{1,12}$/.test(extension)?extension:'.bin');
}
