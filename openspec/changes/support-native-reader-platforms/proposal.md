## Why

统一阅读器在 Windows 导入阶段就会因 Unix 文件锁失败。构建路径、编码、用户登录和外部应用也存在平台假设，导致同一技能无法可靠地在三端使用。

## What Changes

- 统一文件锁、路径保护、构建工具调用、后台服务与桌面入口，沿用原有阅读器和文档格式。
- Windows 支持当前用户登录启动、停止与取消自启。保留 macOS 登录项和 Linux 手动启动。
- 增加隔离验收与跨平台回归，验证安装后的服务能独立运行。

## Capabilities

### New Capabilities

- `native-reader-runtime` 覆盖原生准备、并发保护、本机生命周期和应用打开。

### Modified Capabilities

无。

## Impact

影响技能脚本、阅读器构建与路径处理、测试和使用说明。无需管理员权限或额外 Python 包。登记、阅读历史、项目原件和网页布局保持原样。
