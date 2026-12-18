// Runs only in the disposable copy created by offline.py.
import fs from 'node:fs/promises';
import path from 'node:path';

const [projectRoot, modules] = process.argv.slice(2);
try {
  await fs.symlink(modules, 'node_modules', 'junction');
  const {buildContent} = await import('./build-content.mjs');
  const {verifyBuild} = await import('./verify-build.mjs');
  const {build} = await import('vite');
  const {default: config} = await import('../vite.config.ts');
  const cacheDir = path.resolve('pdf-cache');
  const {warnings} = await buildContent({projectRoot, outputDir:path.resolve('public'), namedDownloads:true, cacheDir});
  await build({...config({mode:'production'}), configFile:false, envFile:false,
    cacheDir:path.resolve('vite-cache'), css:{postcss:{plugins:[]}}, logLevel:'error'});
  const result = await verifyBuild({projectRoot, cacheDir});
  await fs.writeFile('summary.json', JSON.stringify({...result, warnings}));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
