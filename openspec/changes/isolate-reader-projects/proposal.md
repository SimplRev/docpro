## Why
目录编排依赖页面全局变量，测试只能截取源码；搜索和刷新共用一把锁，一个项目会拖住其他项目。

## What Changes
- 目录编排和渲染分离，按节点类型而非路径猜测交互，保留编号、图标与链接。
- 目录及搜索按项目隔离，失败不发布半成品。

## Capabilities
### New Capabilities
- `isolate-reader-projects`: 独立构建导航并隔离并发读取。

### Modified Capabilities
无。

## Impact
共享阅读器与本机服务。原文、项目配置、注册格式及网页地址不变。
