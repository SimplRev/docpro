// Local maintenance only. Never follow references to expand the read scope.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parse, preprocess, postprocess} from 'micromark';
import {allowed, resolveLink} from './content.mjs';
import {read} from './maintenance-files.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const unique = list => [...new Set(list)].sort();
const indexPath = '.docpro/index.json';

function locate(file, text, phrases, targets) {
  const hits = [];
  const events = postprocess(parse().document().write(preprocess()(text, undefined, true)));
  let skip = 0;
  for (const [event, token] of events) {
    const {type, start, end} = token;
    if (['resource', 'definition', 'image', 'codeText', 'codeIndented', 'codeFenced'].includes(type)) {
      skip += event === 'enter' ? 1 : -1;
    }
    if (event !== 'enter') continue;
    if (type === 'resourceDestinationString' && skip === 1) {
      const href = text.slice(start.offset, end.offset);
      if (/^(?:[a-z][\w+.-]*:|[/\\]{2})/i.test(href)) continue;
      const target = resolveLink(href, file)?.id;
      if (targets.has(target)) hits.push({line:start.line, link:target});
    }
    if (type === 'data' && !skip) {
      const fragment = text.slice(start.offset, end.offset);
      for (const phrase of phrases) {
        if (fragment.includes(phrase)) hits.push({line:start.line, phrase});
      }
    }
  }
  return hits;
}

export function review({target, topic, source, allow, phrase, previous}) {
  const root = path.resolve(target);
  if (fs.realpathSync(root) !== root) throw Error('工程根包含符号链接');
  if (previous != null && !/^[a-f0-9]{64}$/.test(previous)) throw Error('旧指纹无效');
  if (!phrase.length || phrase.some(p => !p.trim() || /[\r\n]/.test(p))) throw Error('需要单行短语');
  const raw = read(root, indexPath);
  const index = JSON.parse(raw);
  if (index.schemaVersion !== 1 || !Array.isArray(index.topics)) throw Error('主题索引无效');
  const matches = index.topics.filter(t => t.id === topic);
  if (!topic || matches.length !== 1) throw Error('主题缺失或重复');
  const {primary, sources, related = [], supplements = []} = matches[0];
  if (![sources, related, supplements].every(a => Array.isArray(a) && a.every(x => typeof x === 'string')))
    throw Error('主题关系无效');
  const files = unique(allow), evidence = unique(source), phrases = unique(phrase);
  if (!files.includes(primary) || files.some(f => !allowed(f) || !/^content\/[^?#:\x00-\x1f]+\.md$/.test(f)))
    throw Error('须明确授权主文及逐个 content 正文');
  const refers = (refs, file) => refs.some(ref => ref.split('#')[0] === file);
  for (const id of evidence) {
    if (!/^(?:\.docpro|sources|content)\/[^?#:\x00-\x1f]+\.md$/.test(id) ||
        !allowed(id.slice(id.indexOf('/')+1)) || !refers(sources,id)) throw Error('依据路径无效或未列入主题');
  }
  if (!evidence.length) throw Error('缺少依据');
  const inputs = new Map([[indexPath,raw]]);
  for (const id of unique([...files,...evidence])) inputs.set(id,read(root,id));
  const versions = Object.fromEntries([...inputs].map(([id,text]) => [id,sha(text)]));
  const scope = {topic, primary, evidence, files, phrases, versions};
  const fingerprint = sha(JSON.stringify(scope));
  const targets = new Set([primary,...evidence]);
  const candidates = [], unmatched = [];
  for (const file of files) {
    const roles = [];
    if (file === primary) roles.push('primary');
    if (refers(related,file)) roles.push('related');
    if (refers(supplements,file)) roles.push('supplement');
    const hits = locate(file, inputs.get(file), phrases, targets);
    if (roles.length || hits.length) candidates.push({file,roles,hits});
    else unmatched.push(file);
  }
  return {...scope, fingerprint, comparison: !previous ? 'initial' :
    previous === fingerprint ? 'unchanged' : 'recheck', candidates, unmatched,
    notice:'unmatched 仅列本次授权中未入选的正文。主题关系指整页，行号从 1 开始。未命中或输入未变均不代表通过。'};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    console.log(JSON.stringify(review(JSON.parse(fs.readFileSync(0,'utf8'))),null,2));
  } catch {
    console.error('复核未完成，请检查工程路径、主题索引、授权文件、短语和旧指纹。');
    process.exitCode = 1;
  }
}
