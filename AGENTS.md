# Docpro 维护约定

本仓库是 Docpro 源码的维护入口；在 `docpro/` 开发，仓库技能名为 `docpro`。维护者本机保留 `~/.agents/skills/cfushn_docpro` 作为个人分发副本。功能变更走 OpenSpec；涉及初始化、文档模型或阅读器行为，先读 [SKILL.md](docpro/SKILL.md) 及其链接的对应章节。

## 验证与分发

1. 在仓库验证改动。Python：`python3 -B -m unittest discover -s docpro/scripts -p 'test_*.py'`；前端：进入 `docpro/assets/reader`，安装锁定依赖后运行 `npm test` 和 `npm exec -- tsc --noEmit`。需要看页面时使用隔离预览。
2. 每次更新都检查个人技能有无独有改动，将同一变更按文件落实到 `~/.agents/skills/cfushn_docpro`，再按 [SKILL.md](docpro/SKILL.md) 更新并验证正式阅读器。允许直接编辑个人技能，不等提交；保留个人技能名称、预览、本机案例和运行数据。
3. 提交和推送须等本轮明确通知。仓库提交以功能为批次，推送后核对 GitHub；获准分发个人技能时走 `cosync push --include dot_agents/skills/cfushn_docpro`，核对生效副本和个人私有库 `dot_cosync`。

仓库只存技能源码、模板、测试和维护说明。真实项目文件、案例、注册表、缓存、验收材料、依赖目录及 `~/.docpro/` 运行状态不入库；SimplRev 为公开上游，实验室副本保持私有。
