import type {DocumentRole,PrefixRule} from './types';
export type {DocumentRole} from './types';

// 阅读顺序属于内容配置，不依赖固定项目目录或前端源码。
export function documentRole(id:string,roles:Record<string,DocumentRole>):DocumentRole {
 const role=roles[id];
 if(!role)throw new Error('文档尚未安排阅读顺序与角色：'+id);
 return role;
}

// 正文主章节按层级编号；参考和延伸阅读不占用主线序号。
export function headingRole(title:string):PrefixRule {
 const text=title.replace(/^\d+(?:\.\d+)*[.、\s]+/,'').trim();
 if(/^(?:参考|实现依据|来源(?:与依据)?|依据与来源)$/.test(text))return {label:'参考'};
 if(/^(?:继续阅读|延伸阅读)$/.test(text))return {label:text};
 if(/^(?:补充|其他|附录|拓展)/.test(text))return {label:text};
 return {series:'body'};
}
