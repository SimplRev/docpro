// Offline maintenance only. No registry, service or reader entry point imports this module.
import fs from 'node:fs';
import path, {posix} from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parse, preprocess, postprocess} from 'micromark';
import {allowed, loadConfig, resolveLink} from './content.mjs';
import {anchors} from './check-content.mjs';

const CONFIG = 'docpro.config.json', INDEX = '.docpro/index.json';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const page = id => allowed(id) && /^content\/.+\.md$/.test(id) && !/[?#:\x00-\x1f]/.test(id);
const editable = id => page(id) || id === CONFIG || id === INDEX;

function inspect(root, id) {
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

function read(root, id) {
  const file = inspect(root,id);
  if (!file) throw Error('文件不存在 '+id);
  return new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(file));
}

// Parse validated JSON in source order to preserve formatting, escapes and duplicate values.
function jsonStrings(source, visit) {
  JSON.parse(source);
  const tokens = [...source.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g)];
  let i = 0;
  function value(keys) {
    const token = tokens[i++], raw = token[0];
    if (raw === '{') {
      const seen = new Set();
      while (tokens[i][0] !== '}') {
        const key = tokens[i++], name = JSON.parse(key[0]);
        if (seen.has(name)) throw Error('重复 JSON 键 '+name);
        seen.add(name);
        visit([...keys,name],key,true);
        i++;
        value([...keys,name]);
        if (tokens[i][0] === ',') i++;
      }
      i++;
    } else if (raw === '[') {
      let n = 0;
      while (tokens[i][0] !== ']') {
        value([...keys,n++]);
        if (tokens[i][0] === ',') i++;
      }
      i++;
    } else if (raw.startsWith('"')) visit(keys,token,false);
  }
  value([]);
}

async function preview(root, options) {
  const {move,allow,review} = options;
  const binaries = new Set();
  const inputs = new Map(), changes = [], issues = [], files = [];
  const get = id => {
    if (!inputs.has(id)) inputs.set(id,read(root,id));
    return inputs.get(id);
  };
  get(CONFIG);
  const config = await loadConfig(root);
  if (config.mode === 'documents' || !move.length) throw Error('需要工程模式和明确移动记录');
  const index = JSON.parse(get(INDEX));
  if (index.schemaVersion !== 1 || !Array.isArray(index.topics)) throw Error('主题索引无效');
  const registered = new Set([config.home,...Object.keys(config.documents).filter(page)]);
  const aliases = config.publish.aliases || {};
  const moves = new Map(), origins = new Map(), blocked = new Set();
  let needsConfig = false;
  const issue = (file,reason,ref,line) => issues.push({file,reason,ref,line});
  for (const [old,next] of move) {
    let reason;
    if (!page(old) || !page(next)) reason = '非正文路径或越界';
    else if (review.includes(old)) reason = '含义变化，需助手复核';
    else if (move.filter(([a,b])=>a===old || b===next).length!==1 ||
             move.some(([a,b])=>a===next || b===old)) reason = '拆分、合并或链式移动';
    else if (Object.hasOwn(aliases,old) || Object.hasOwn(aliases,next)) reason = '别名冲突';
    else if (registered.has(old) === registered.has(next)) reason = '登记缺失或冲突';
    else if (Object.values(aliases).includes(old)) reason = '别名目标需人工复核';
    else if (registered.has(old) && old.split('/')[1]!==next.split('/')[1] &&
             (config.sections.some(s=>s.landing===old) || config.documents[old]?.parent ||
              Object.values(config.documents).some(d=>d.parent===old))) reason = '跨分类导航需复核';
    else try {
      if (inspect(root,old)) reason = '旧路径仍存在';
      else get(next);
    } catch (e) { reason = e.message; }
    if (reason) {
      issue(old,reason,next);
      blocked.add(old);
      blocked.add(next);
    } else {
      if (registered.has(old) && !allow.includes(CONFIG)) {
        needsConfig = true;
        issue(old,'须先授权同步登记',next);
      }
      moves.set(old,next);
      origins.set(next,old);
    }
  }
  const published = new Set([...registered].map(id=>moves.get(id) || id));
  const resources = new Set([...config.publish.assets,...config.publish.sources]);
  for (const file of new Set([CONFIG,INDEX,...published])) {
    if (blocked.has(file) || (!editable(file))) continue;
    let source;
    try { source = get(file); } catch(e) { issue(file,e.message); continue; }
    const patches = [];
    function replace(start,end,after) {
      const before = source.slice(start,end);
      if (before === after) return;
      const line = source.slice(0,start).split('\n').length;
      if (!allow.includes(file) || needsConfig)
        return issue(file,allow.includes(file) ? '登记未授权' : '未授权',before,line);
      patches.push({start,end,after});
      changes.push({file,line,start,before,after});
    }
    if (file === CONFIG || file === INDEX) {
      jsonStrings(source,(keys,token,key)=>{
        const [a,b,c,d] = keys, n = keys.length;
        const relevant = file === CONFIG
          ? (key ? a==='documents' && n===2 :
            (a==='home' && n===1) || (a==='sections' && c==='landing' && n===3) ||
            (a==='documents' && c==='parent' && n===3))
          : !key && a==='topics' && typeof b==='number' &&
            ((c==='primary' && n===3) || (['related','sources','supplements'].includes(c) && n===4 && typeof d==='number'));
        const raw = JSON.parse(token[0]), [id,...parts] = raw.split('#');
        if (blocked.has(id) && relevant) return issue(file,'映射待复核',raw);
        if (!moves.has(id)) return;
        if (!relevant) return;
        const next = moves.get(id);
        if (parts.length && (c==='primary' || file===CONFIG || !anchors(get(next)).has(parts.join('#'))))
          return issue(file,'章节无效',raw);
        replace(token.index,token.index+token[0].length,JSON.stringify(next+raw.slice(id.length)));
      });
    } else {
      const old = origins.get(file) || file;
      const events = postprocess(parse().document().write(preprocess()(source,undefined,true)));
      for (const [kind,t] of events) {
        if (kind!=='enter' || !['resourceDestinationString','definitionDestinationString'].includes(t.type)) continue;
        const start = t.start.offset, raw = source.slice(start,t.end.offset);
        const problem = reason => issue(file,reason,raw,t.start.line);
        if (/^(?:[a-z][\w+.-]*:|\/\/|#|\?)/i.test(raw)) continue;
        const pathname = raw.split(/[?#]/)[0];
        let decoded;
        try { decoded = decodeURIComponent(pathname); } catch { problem('编码无效'); continue; }
        if (/\\|%2f|&(?:#|\w+;)/i.test(pathname) || decoded.includes('\\')) { problem('复杂转义'); continue; }
        const id = posix.normalize(decoded.startsWith('/') ? decoded.slice(1) : posix.join(posix.dirname(old),decoded));
        if (!allowed(id) || resolveLink(raw,old)?.id!==id) { problem('路径越界或解析不一致'); continue; }
        if (blocked.has(id)) { problem('映射待复核'); continue; }
        if (old===file && !moves.has(id)) {
          if (page(id) && !published.has(id) && !Object.hasOwn(aliases,id)) problem('无已登记目标或移动记录');
          continue;
        }
        const next = moves.get(id) || id;
        const current = resolveLink(raw,file)?.id;
        if (current===next) continue;
        if (Object.hasOwn(aliases,id) || Object.hasOwn(aliases,current) ||
            (old!==file && (published.has(current) || resources.has(current)))) {
          problem('当前路径已有目标或别名，需复核'); continue;
        }
        if (!published.has(next) && !resources.has(next)) { problem('无已发布目标'); continue; }
        try {
          if (old!==file && current && allowed(current) && inspect(root,current))
            throw Error('当前位置已有文件，需复核');
          const target = next.startsWith('brand/') ? 'public/'+next : next;
          if (!inspect(root,target)) throw Error('目标缺失');
          const anchor = resolveLink(raw,old).anchor;
          if (next.endsWith('.md')) {
            if (anchor && !anchors(get(target)).has(anchor)) throw Error('缺少章节');
            get(target);
          } else {
            binaries.add(target);
            inputs.set(target,digest(fs.readFileSync(path.join(root,target))));
          }
          const relative = decoded.startsWith('/') ? '/'+next : posix.relative(posix.dirname(file),next);
          const encoded = relative.split('/').map(s=>encodeURIComponent(s).replaceAll('(','%28').replaceAll(')','%29')).join('/');
          if (resolveLink(encoded,file,aliases)?.id!==next) throw Error('目标解析冲突');
          replace(start,start+pathname.length,encoded);
        } catch(e) { problem(e.message); }
      }
    }
    if (patches.length) {
      let after = source;
      for (const p of patches.reverse()) after = after.slice(0,p.start)+p.after+after.slice(p.end);
      files.push({file,before:source,after});
    }
  }
  const token = digest([root,move,allow,review,[...inputs],changes,issues]);
  function verify() {
    const expected = new Map(inputs);
    for (const {file,after} of files) expected.set(file,after);
    for (const [id,data] of expected) {
      const actual = binaries.has(id) ? digest(fs.readFileSync(inspect(root,id))) : read(root,id);
      if (actual!==data) throw Error('批次复查失败 '+id);
    }
    for (const id of moves.keys()) if (inspect(root,id)) throw Error('旧路径重新出现 '+id);
  }
  return {token,changes,issues,files,verify};
}

function store(root,create) {
  const dir = path.join(root,'.docpro','work');
  if (create && !fs.existsSync(dir)) fs.mkdirSync(dir,{mode:0o700});
  if (fs.realpathSync(dir)!==dir || !fs.lstatSync(dir).isDirectory()) throw Error('恢复目录不安全');
  return dir;
}

// Capture the actual directory entry, not just the bytes observed before replacement.
// Keep the displaced inode: writers with an already open descriptor may still save to it.
function write(root,file,before,after,dir) {
  const dest = inspect(root,file);
  const saved = path.join(dir,'saved'), staged = path.join(dir,'staged');
  const stat = fs.statSync(dest);
  if (stat.dev!==fs.statSync(dir).dev) throw Error('恢复目录与目标不在同一文件系统');
  fs.writeFileSync(staged,after,{flag:'wx',mode:0o600,flush:true});
  fs.chmodSync(staged,stat.mode & 0o777);
  // Fail before displacing anything on filesystems without hard links.
  const probe = path.join(dir,'probe');
  fs.linkSync(staged,probe);
  fs.unlinkSync(probe);
  if (read(root,file)!==before) throw Error('写入前文件改变 '+file);
  fs.renameSync(dest,saved);
  const original = () => {
    const actual = fs.lstatSync(saved);
    if (!actual.isFile() || actual.nlink!==1) throw Error('移出文件类型改变');
    return fs.readFileSync(saved);
  };
  const verifySaved = () => {
    if (!original().equals(Buffer.from(before))) throw Error('并发保存冲突 '+file+'，原件 '+saved);
  };
  try {
    verifySaved();
    fs.linkSync(staged,dest); // Exclusive: no replacement if another save won the race.
  } catch (error) {
    if (error.code!=='EEXIST') {
      // Restore a separate copy only into an empty slot. Never unlink a live path.
      const restore = path.join(dir,'restore');
      fs.writeFileSync(restore,original(),{flag:'wx',mode:fs.statSync(saved).mode & 0o777,flush:true});
      fs.linkSync(restore,dest);
      fs.unlinkSync(restore);
    }
    throw Error('写入冲突 '+file+'，保留原件 '+saved+'，'+error.message);
  }
  fs.unlinkSync(staged);
  verifySaved();
  if (read(root,file)!==after) throw Error('写后复查失败 '+file);
  return verifySaved;
}

const notice = '如编辑器仍持有旧文件，迟到的保存可能落在 recovery 下对应路径的 saved，请核对后再清理。';

function batch(root,id,files,reverse,writer) {
  const dir = fs.mkdtempSync(path.join(store(root,false),'repair-'+id+(reverse?'-undo-':'-apply-')));
  const checks = [];
  try {
    for (const {file,before,after} of files) {
      const slot = path.join(dir,file);
      fs.mkdirSync(slot,{recursive:true,mode:0o700});
      const check = reverse ? writer(root,file,after,before,slot) : writer(root,file,before,after,slot);
      if (check) checks.push(check);
    }
    for (const check of checks) check();
    return dir;
  } catch (error) {
    throw Error(error.message+'；恢复目录 '+dir+'，核对同名路径下的 saved 及批次 JSON');
  }
}

function undo(root,id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('撤回编号无效');
  store(root,false);
  const record = JSON.parse(read(root,'.docpro/work/repair-'+id+'.json'));
  if (record.root!==root || digest(record)!==id) throw Error('恢复材料不匹配');
  const pending = record.files.filter(({file,before,after})=>{
    if (!editable(file)) throw Error('路径无效');
    const now = read(root,file);
    if (now===before) return false;
    if (now!==after) throw Error('撤回冲突，请保留现场 '+file);
    return true;
  });
  const recovery = pending.length ? batch(root,id,pending.reverse(),true,write) : undefined;
  for (const {file,before} of record.files) {
    if (read(root,file)!==before) throw Error('撤回后复查冲突 '+file+'，恢复位置 '+(recovery || store(root,false)));
  }
  return {restored:pending.map(p=>p.file),recovery,notice:recovery ? notice : undefined};
}

export async function repair(options, writer=write) {
  const root = path.resolve(options.target);
  if (fs.realpathSync(root)!==root) throw Error('工程根包含符号链接');
  if (options.undo!==null) return undo(root,options.undo);
  const {files,verify,...report} = await preview(root,options);
  if (options.apply===null) return report;
  if (options.apply!==report.token) throw Error('预览已过期，请重新预览');
  if (!files.length) return report;
  const record = {root,files,nonce:randomUUID()};
  const id = digest(record);
  fs.writeFileSync(path.join(store(root,true),'repair-'+id+'.json'),JSON.stringify(record),
                   {flag:'wx',mode:0o600,flush:true});
  try {
    if ((await preview(root,options)).token!==report.token) throw Error('依赖改变');
    const recovery = batch(root,id,files,false,writer);
    verify();
    return {...report,undo:id,recovery,notice,verified:files.map(f=>f.file)};
  } catch(e) {
    throw Error(e.message+'；先核对 .docpro/work/repair-'+id+'*，无冲突可使用 --undo '+id);
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(await repair(JSON.parse(fs.readFileSync(0,'utf8'))),null,2)); }
  catch(e) { console.error(e.message); process.exitCode=1; }
}
