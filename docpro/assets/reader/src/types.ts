export interface PrefixRule {label?:string;series?:string;original?:boolean;identity?:boolean;unit?:string}
export interface HeadingRule extends PrefixRule {title:string}
export interface DocumentRole {id?:string;order:number;nav:PrefixRule;displayTitle?:string;updated?:string;parent?:string;icon?:RootIcon}
import type {RootIcon} from './icons';
export type {RootIcon} from './icons';
export interface DirectoryNode {mediaIcon?:"video"|"image";id:string;title:string;kind:'folder'|'document';pageId?:string;children:DirectoryNode[]}
export interface SectionConfig {id:string;title:string;icon:RootIcon;landing:string;showChildrenAtRoot?:boolean}
export interface DocConfig {
 schemaVersion:1;
 mode?:'documents';
 ignore?:string[];
 tree?:DirectoryNode[];
 project:{id:string;title:string;subtitle?:string;logo:string;mark?:string;cover?:string};
 home:string;
 sections:SectionConfig[];
 documents:Record<string,DocumentRole>;
 publish:{sources:string[];assets:string[];aliases:Record<string,string>};
}
export interface Presentation {order?:number;nav:PrefixRule;displayTitle?:string;parent?:string;headings:HeadingRule[]}
export interface TextChunk {src:string;bytes:number}
export interface SearchText {id:string;text:string;title?:string;assetId?:string;page?:number}
export interface Page {id:string;title:string;markdown?:string;body?:TextChunk;section:string;updated?:string;sourceOnly?:boolean;generated?:boolean;presentation?:Presentation}
export interface Asset {saveData?:string;mime:string;url?:string;bytes?:number;data?:string;src?:string}
export interface Payload {config:DocConfig;icons?:Record<string,string>;pages:Page[];assets:Record<string,Asset>;builtAt:string;aliases?:Record<string,string>;search?:TextChunk;live?:boolean}
export interface DocproRuntime {projectId:string;apiBase:string;token:string}
export interface GlobalNavNode {id:string;name:string;desc:string;child:GlobalNavNode[];path?:string;focus?:string;projectId?:string;readingId?:string;url?:string;available?:boolean}
export interface GlobalRegistry {schemaVersion:1;nodes:GlobalNavNode[];lastProject:string|null}
declare global {interface Window {DOCPRO_CONTENT:Payload;DOCPRO_ASSETS?:Record<string,{data:string}>;DOCPRO_TEXT?:Record<string,unknown>;DOCPRO_RUNTIME?:DocproRuntime}}
