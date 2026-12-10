import type {SectionConfig} from './types';
type Branch = {id:string;children:readonly unknown[]};
export function treeBulkAction(roots:readonly Branch[],expanded:ReadonlySet<string>):'expand'|'collapse'|undefined {
 // An open descendant is visible only when its root is open as well.
 if(roots.some(root=>root.children.length && expanded.has(root.id)))return 'collapse';
 return roots.some(root=>root.children.length)?'expand':undefined;
}
export function applyTreeBulkAction(action:'expand'|'collapse',nodes:Iterable<Branch>,expanded:Set<string>){
 expanded.clear();
 if(action==='expand')for(const node of nodes)if(node.children.length)expanded.add(node.id);
}
/** 分类顺序与入口统一取自内容配置。 */
export function sectionLandingPages(sections:readonly SectionConfig[],pageIds:ReadonlySet<string>):Map<string,string> {
 return new Map(sections.filter(section=>pageIds.has(section.landing)).map(section=>[section.id,section.landing]));
}
