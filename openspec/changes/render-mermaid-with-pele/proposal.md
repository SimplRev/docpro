## Why

同一幅多分支流程图在现有阅读器里出现较多中文换行和折线。读者已对照同一份源码，选择使用 Orca 同款 Pele 的布局和连线。

## What Changes

- 公共阅读器在图表接近视口时用 Pele 生成 SVG，图表配色、系统字体、节点和走线与所选预览一致。
- 保存原有 Markdown、全屏和错误提示。对新版无法解析的已有图表保留有限的兼容处理。
- 正式阅读、纯文档、预览和新导出的离线手册共用实现。其他思维导图和全文检索不变。

## Capabilities

### New Capabilities

- `reader-mermaid` 规定 Mermaid 围栏的展示、隔离、兼容和降级行为。

### Modified Capabilities

无。

## Impact

修改公共阅读器的包清单、渲染逻辑、图表样式、测试和许可说明。无需迁移项目内容、后端 API 或登记数据。
