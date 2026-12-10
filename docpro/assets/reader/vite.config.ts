import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig(({mode}) => ({
  base: mode === 'shared' ? '/_reader/' : './',
  ...(mode === 'shared' ? {publicDir: false as const} : {}),
  plugins: [
    {
      name: 'docpro-local-file-entry',
      apply: 'build',
      // 源入口仅负责双击启动；成品必须移除，避免递归跳转到dist/dist。
      transformIndexHtml: {
        order: 'pre',
        handler: html => html.replace(/\s*<script id="local-file-entry">[\s\S]*?<\/script>/, ''),
      },
    },
    ...(mode === 'shared' ? [] : [viteSingleFile()]),
  ],
  server: {host:'127.0.0.1'},
  build: {target:'es2022', chunkSizeWarningLimit:9000},
}));
