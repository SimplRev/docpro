import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../vite.config.ts';

test('共享模式只编译公共阅读器且保留外置资源，独立模式仍内联并复制public',()=>{
 const shared=config({mode:'shared',command:'build'}),standalone=config({mode:'production',command:'build'});
 assert.equal(shared.base,'/_reader/');
 assert.equal(shared.publicDir,false);
 assert.equal(standalone.base,'./');
 assert.equal(standalone.publicDir,undefined);
 assert.equal(standalone.plugins.length,shared.plugins.length+1);
 assert.ok(standalone.plugins.some(plugin=>plugin.name.includes('singlefile')));
 assert.ok(shared.plugins.every(plugin=>!plugin.name.includes('singlefile')));
 for(const value of [shared,standalone]){
  const html=value.plugins[0].transformIndexHtml.handler('<head><script id="local-file-entry">location.replace("dist")</script></head>');
  assert.doesNotMatch(html,/local-file-entry|location.replace/);
 }
});
