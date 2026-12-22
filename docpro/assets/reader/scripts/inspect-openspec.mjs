// Local maintenance only. The external CLI never runs in either input tree.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {inspect, read} from './maintenance-files.mjs';
import {review} from './review-rule.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const version = '1.4.1';
function check(ok, code = 'unexpected-output') {
  if (!ok) throw new Error(code);
}

function directory(name) {
  check(path.isAbsolute(name) && fs.realpathSync(name) === name &&
    fs.statSync(name).isDirectory(), 'invalid-root');
  return name;
}

function installation(cli, roots) {
  check(path.isAbsolute(cli), 'absolute-cli-required');
  check(fs.existsSync(cli), 'missing-cli');
  const entry = fs.realpathSync(cli);
  const pkg = path.dirname(path.dirname(entry));
  check(!roots.some(root => [entry, process.execPath].some(p => p.startsWith(root + path.sep))) &&
    ['/opt/homebrew','/usr/local'].some(prefix =>
      pkg === prefix+'/lib/node_modules/@fission-ai/openspec') && entry === path.join(pkg,'bin/openspec.js'),
    'untrusted-cli');
  const meta = JSON.parse(read(pkg,'package.json'));
  check(meta.name === '@fission-ai/openspec' && meta.version === version, 'unsupported-version');
  check(sha(read(pkg,'bin/openspec.js')) ===
    'ca136f0e9fd4951dcf93d8ed729ebc97b2d97d3980cd9dc9d42fc80e32e797c6', 'unexpected-launcher');
  return entry;
}

function query(entry, cwd, args, validation = false) {
  const env = {HOME:cwd, TMPDIR:cwd, XDG_CONFIG_HOME:cwd, XDG_CACHE_HOME:cwd,
    OPENSPEC_TELEMETRY:'0', CI:'1', NO_COLOR:'1', PATH:''};
  const result = spawnSync(process.execPath, [entry,...args], {
    cwd, env, timeout:10000, killSignal:'SIGKILL', maxBuffer:1024*1024,
    stdio:['ignore','pipe','pipe']
  });
  check(result.error?.code !== 'ETIMEDOUT', 'timeout');
  check(!result.error && (result.status === 0 || (validation && result.status === 1)), 'cli-failed');
  let value;
  try {
    const text = new TextDecoder('utf8',{fatal:true}).decode(result.stdout).trim();
    value = args[0] === '--version' ? text : JSON.parse(text);
  } catch {
    throw Error(result.status ? 'cli-failed' : 'unexpected-output');
  }
  return {value, status:result.status};
}

export function validateResult({value, status}, expected) {
  check(value?.version === '1.0' && Array.isArray(value.items) && value.items.length === expected.length);
  const items = expected.map(key => {
    const item = value.items.find(i => i && i.type + '/' + i.id === key);
    check(typeof item?.valid === 'boolean' && Array.isArray(item.issues) &&
      item.issues.every(issue => ['ERROR','WARNING','INFO'].includes(issue?.level)) &&
      item.valid === !item.issues.some(issue => issue.level === 'ERROR' || issue.level === 'WARNING'));
    return {id:item.id, type:item.type, valid:item.valid, issues:item.issues.length};
  });
  const failed = items.filter(i => !i.valid).length;
  const totals = value.summary?.totals;
  check(totals?.items === items.length && totals.failed === failed &&
    totals.passed === items.length - failed && status === Number(failed > 0));
  return items;
}

export function progressResult(value, change) {
  check(Array.isArray(value?.changes) && value.changes.length === 1);
  const item = value.changes[0];
  check(item?.name === change && Number.isSafeInteger(item.completedTasks) &&
    Number.isSafeInteger(item.totalTasks) && item.completedTasks >= 0 && item.completedTasks <= item.totalTasks);
  return {done:item.completedTasks, total:item.totalTasks};
}

function snapshot(project, cwd, file) {
  if (!inspect(project,file)) return {file, missing:true};
  const text = read(project,file);
  const copy = path.join(cwd,file);
  fs.mkdirSync(path.dirname(copy), {recursive:true});
  fs.writeFileSync(copy,text,{flag:'wx'});
  const headings = [];
  const lines = text.split(/\r?\n/);
  let fence;
  for (const [i,line] of lines.entries()) {
    const mark = line.match(/^ {0,3}(`{3,}|~{3,})/u)?.[1];
    if (fence) {
      if (mark?.startsWith(fence) && line.trim() === mark) fence = undefined;
    } else if (mark) fence = mark;
    else if (/^#{1,3} /.test(line)) headings.push({line:i+1, title:line});
  }
  for (const [i,h] of headings.entries()) {
    if (h.title.startsWith('### Requirement: ')) {
      h.section = sha(lines.slice(h.line-1, headings[i+1]?.line - 1 || lines.length).join('\n').trimEnd());
    }
  }
  return {file, sha256:sha(text), headings};
}

export function inspectSpecs(options) {
  const {project,target,change,capability,cli,scratch,previous,...scope} = options;
  check(process.platform !== 'win32', 'unsupported-platform');
  const roots = [directory(project),directory(target)];
  directory(scratch);
  check(roots.every(root => root !== '/' && scratch !== root && !scratch.startsWith(root+'/')),
    'unsafe-scratch');
  directory(path.join(project,'openspec'));
  check(capability?.length && [change,...capability].every(id =>
    typeof id === 'string' && /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id) && id !== 'archive'), 'invalid-id');
  check(previous == null || /^[0-9a-f]{64}$/.test(previous), 'invalid-fingerprint');
  const entry = installation(cli,roots);
  const reader = review({target,...scope});
  delete reader.comparison;
  const cwd = fs.mkdtempSync(path.join(scratch,'docpro-'));
  try {
    for (const dir of ['.git','openspec/specs','openspec/changes']) fs.mkdirSync(path.join(cwd,dir),{recursive:true});
    const get = file => snapshot(project,cwd,file);
    const base = 'openspec/changes/'+change;
    const proposal = get(base+'/proposal.md'), tasks = get(base+'/tasks.md');
    const requirements = [...new Set(capability)].sort().map(id => ({
      id, current:get('openspec/specs/'+id+'/spec.md'), proposed:get(base+'/specs/'+id+'/spec.md')
    }));
    const active = !proposal.missing || !tasks.missing || requirements.some(r => !r.proposed.missing);
    const expected = requirements.filter(r => !r.current.missing).map(r => 'spec/'+r.id);
    if (active) expected.push('change/'+change);
    check(query(entry,cwd,['--version']).value === version, 'unsupported-version');
    const progress = active && !tasks.missing ?
      progressResult(query(entry,cwd,['list','--json']).value,change) : null;
    const strict = expected.length ? validateResult(
      query(entry,cwd,['validate','--all','--strict','--json'],true),expected) : [];
    const report = {version, requirements, change, proposal, tasks, progress, strict, reader};
    const fingerprint = sha(JSON.stringify([project,target,report]));
    return {...report, fingerprint, comparison:!previous ? 'initial' :
      previous === fingerprint ? 'unchanged' : 'recheck',
      notice:'仅核对所选文件。任务、校验和提案不能证明生效或实现。缺失不能证明已归档。逐条回读原文和关联页。'};
  } finally {
    fs.rmSync(cwd,{recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const single = ['project','target','change','cli','scratch','topic','previous'];
    const keys = [...single,'capability','source','allow','phrase'];
    const {values} = parseArgs({options:Object.fromEntries(keys.map(k =>
      [k,{type:'string', multiple:!single.includes(k)}]))});
    console.log(JSON.stringify(inspectSpecs(values),null,2));
  } catch (error) {
    console.error(/^[a-z-]+$/.test(error.message) ? error.message : 'invalid-input-or-scope');
    process.exitCode = 1;
  }
}
