## Why

既有 Typora 笔记和讲义中，跨行内联公式显示为原文，部分对齐公式回退为红色错误文字。

## What Changes

- 识别同一 Markdown 段落内折行书写的内联公式。
- 仅在 KaTeX 无法解析时兼容未分组的粗体上下标，以及整块的 `flalign` / `flalign*`。

## Capabilities

### New Capabilities

- `typora-math-compat`：共享阅读器的常见公式兼容。

### Modified Capabilities

无。

## Impact

纯文档、工程和静态构建共用渲染规则；不改源 Markdown，不新增引擎或联网依赖。
