import type {SectionConfig} from './types';
/** 分类顺序与入口统一取自内容配置。 */
export function sectionLandingPages(sections:readonly SectionConfig[],pageIds:ReadonlySet<string>):Map<string,string> {
 return new Map(sections.filter(section=>pageIds.has(section.landing)).map(section=>[section.id,section.landing]));
}
