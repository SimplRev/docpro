## Why

文件夹不需要独立索引页；切换项目时旧目录状态也不应盖过当前焦点。

## What Changes

- 文件夹只切换展开状态，纯文档只生成一个导航首页。
- 跨项目只展开焦点的祖先；重选当前项目重新读原文并保留当前文档和展开状态。

## Capabilities

### New Capabilities

- `folder-navigation`：区分文件夹、文档和项目刷新。

### Modified Capabilities

无。

## Impact

阅读器、纯文档目录模型与既有焦点历史；不改项目原文。
