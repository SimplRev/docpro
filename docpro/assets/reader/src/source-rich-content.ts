import type {Inline, MarkmapNode, Primitive, Theme} from '@markmap/core';
import hljs from 'highlight.js/lib/common';
import nginx from 'highlight.js/lib/languages/nginx';
import ini from 'highlight.js/lib/languages/ini';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import groovy from 'highlight.js/lib/languages/groovy';
import properties from 'highlight.js/lib/languages/properties';

for (const [name, grammar] of Object.entries({nginx, ini, dockerfile, groovy, properties})) {
  hljs.registerLanguage(name, grammar);
}
const escape = (value:string) => value.replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]!));
const aliases:Record<string,string> = {sh:'bash', shell:'bash', console:'bash', yml:'yaml', conf:'ini', env:'ini', js:'javascript', ts:'typescript', py:'python', plain:'plaintext'};

export function highlightSource(label:string, code:string) {
  const name = label.trim().toLowerCase(), language = Object.hasOwn(aliases, name) ? aliases[name] : name;
  const known = !!language && !!hljs.getLanguage(language);
  return {language, known, html:known ? hljs.highlight(code, {language, ignoreIllegals:true}).value : escape(code)};
}

/** Read only the source marker immediately preceding this code fence. */
export function sourceCodeOptions(precedingHTML = '') {
  const marker = /^<div class="yq-code-options(?: [\w-]+)*"[^>]*>/.exec(precedingHTML)?.[0];
  return {
    numbered:!!marker,
    wrap:!!marker && /\bclass="[^"]*\byq-wrap\b/.test(marker),
    ranges:marker?.match(/\bdata-yq-ranges="([\d:,]+)"/)?.[1] || '',
  };
}

/** Line numbers are CSS-only. Copying code retains its exact text and newlines. */
export function numberedCode(highlightHTML:string, marks = ''):string {
  const ranges = marks.split(',').map(pair => /^(\d+):(\d+)$/.exec(pair)).filter(Boolean)
    .map(match => [Number(match![1]), Number(match![2])]).filter(([from, to]) => to > from);
  const classes:string[] = [], lines:string[] = [''];
  let offset = 0;
  const unescape = (value:string) => value.replace(/&(amp|lt|gt|quot|#x27|#39);/g,
    (_, key:string) => ({amp:'&', lt:'<', gt:'>', quot:'"', '#x27':"'", '#39':"'"}[key]!));
  // Input is the highlighter's escaped text and trusted span tokens, never source HTML.
  for (const part of highlightHTML.split(/(<span class="[\w -]+">|<\/span>)/g)) {
    if (part.startsWith('<span class="')) { classes.push(part); continue; }
    if (part === '</span>') { classes.pop(); continue; }
    const text = unescape(part);
    let i = 0;
    while (i < text.length) {
      if (text[i] === '\n') { lines.push(''); i++; offset++; continue; }
      const endLine = text.indexOf('\n', i);
      let width = Math.min(text.length, endLine < 0 ? text.length : endLine) - i, marked = false;
      for (const [from, to] of ranges) {
        if (offset < from) width = Math.min(width, from - offset);
        else if (offset < to) { width = Math.min(width, to - offset); marked = true; }
      }
      const segment = escape(text.slice(i, i + width));
      lines[lines.length - 1] += classes.join('') + (marked ? '<mark class="yq-code-emphasis">' + segment + '</mark>' : segment) + '</span>'.repeat(classes.length);
      offset += width; i += width;
    }
  }
  const trailingNewline = lines.length > 1 && lines.at(-1) === '';
  if (trailingNewline) lines.pop();
  return lines.map((body, i) => `<span class="yq-code-line" data-line="${i + 1}">${body}</span>`).join('\n') + (trailingNewline ? '\n' : '');
}

/** jsMind labels are literal text, not Markdown; preserve source IDs and fold state. */
export function readMindTree(json:string):MarkmapNode {
  const value:unknown = JSON.parse(json);
  const record = (input:unknown):input is Record<string,unknown> => !!input && typeof input === 'object' && !Array.isArray(input);
  if (!record(value) || value.format !== 'node_tree') throw Error('思维导图格式不受支持');
  const used = new Set<string>();
  function visit(node:unknown, depth:number):MarkmapNode {
    if (!record(node) || depth > 200 || typeof node.id !== 'string' || !node.id || used.has(node.id) ||
        typeof node.topic !== 'string' || (node.children !== undefined && !Array.isArray(node.children))) throw Error('思维导图节点无效');
    used.add(node.id);
    const data:Record<string,unknown> = node.expanded === false ? {fold:true} : {};
    for (const key of ['treeEdgeStroke', 'rootFill']) {
      if (typeof node[key] === 'string' && /^#[\da-f]{6}$/i.test(node[key])) data[key] = node[key];
    }
    return {id:node.id, type:depth === 0 ? 'heading' : 'listItem', content:[{type:'text', value:node.topic}],
      notes:[], data, children:(node.children ?? []).map((child:unknown) => visit(child, depth + 1))};
  }
  return visit(value.data, 0);
}

/** Match source branch colors and count all hidden descendants in folded badges. */
export function sourceMindmapTheme(root:MarkmapNode, base:Theme):Theme {
  const sizes = new Map<string,number>(), colors = new Map<string,string>();
  function visit(node:MarkmapNode, inherited:string):number {
    const color = String(node.data.treeEdgeStroke || inherited);
    colors.set(node.id, color);
    const count = node.children.reduce((sum, child) => sum + 1 + visit(child, color), 0);
    sizes.set(node.id, count);
    return count;
  }
  visit(root, '#6F81DB');
  return {...base, name:'yuque-board', node:{...base.node, padding:[5, 10, 4, 10],
    anchor(rect, side, context) {
      return {x:side === 'left' ? rect.x : rect.x + rect.width,
        y:rect.y + (context.depth ? rect.height : rect.height / 2), side};
    },
    render(node, box, context):Primitive[] {
      const w = box.width, h = box.height, y = context.depth ? h : h / 2, color = colors.get(node.id)!;
      const shapes:Primitive[] = context.depth ? [{kind:'path', d:`M0,${y}H${w}`, stroke:color, strokeWidth:2}] :
        [{kind:'rect', x:0, y:0, w, h, r:3, fill:String(node.data.rootFill || '#F5F5F5')}];
      if (context.hasChildren && context.folded) {
        const label = String(sizes.get(node.id)), badgeWidth = Math.max(16, 5 + label.length * 7);
        shapes.push({kind:'rect', x:w - badgeWidth / 2, y:y - 8, w:badgeWidth, h:16, r:8, fill:color},
          {kind:'text', x:w - label.length * 3.25, y:y + 4, runs:[{text:label, x:0, y:0, font:{...base.font, size:11, weight:600}, fill:'#fff'}]});
      }
      return shapes;
    }},
    edge:{render(from, to, context) {
      const mid = (from.x + to.x) / 2;
      return [{kind:'path', d:`M${from.x},${from.y}C${mid},${from.y} ${mid},${to.y} ${to.x},${to.y}`,
        stroke:colors.get(context.target.id), strokeWidth:2}];
    }},
  };
}

type LinkResult = string | undefined | (() => Promise<string | undefined>);

/** Rewrite the parsed tree, so links stay correct after the map folds or redraws. */
export async function rewriteMindmapLinks(root:MarkmapNode, resolve:(href:string) => LinkResult):Promise<void> {
  async function inlines(values:Inline[]):Promise<Inline[]> {
    const rewritten = await Promise.all(values.map(async (value):Promise<Inline[]> => {
      if ('children' in value) value.children = await inlines(value.children) as typeof value.children;
      if (value.type !== 'link') return [value];
      let url:string | undefined;
      try {
        const result = resolve(value.url);
        url = typeof result === 'function' ? await result() : result;
      } catch { /* Missing attachments retain their label, not an unusable local URL. */ }
      if (!url) return value.children;
      value.url = url;
      return [value];
    }));
    return rewritten.flat();
  }
  async function visit(node:MarkmapNode):Promise<void> {
    node.content = await inlines(node.content);
    await Promise.all(node.children.map(visit));
  }
  await visit(root);
}
