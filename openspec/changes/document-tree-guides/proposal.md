## Why
目录只有缩进时不易看出某一项属于哪个文件夹，尤其在多个分支相邻时。

## What Changes
左侧文档目录使用树枝连线标明父子和同级关系，沿用当前行高、文件图标与选中效果。
原单向折叠按钮改为按可见状态切换的「收起全部 / 展开全部」。
目录行末显示直属条目数，不依赖图标；普通文档不显示计数。
工程分类可从技能内的完整 Tabler 离线图库选择图标；保留项目品牌。
此行为取代 `peek-collapsed-directories` 中「全部收起后禁用」的旧约定；目录悬停预览不变。

## Capabilities
### New Capabilities
- `document-tree-guides`：在文档树中按实际可见结构绘制连线。

### Modified Capabilities
无。

## Impact
仅影响共享阅读器的文档导航，不改注册信息、排序、项目内容或章节目录。
