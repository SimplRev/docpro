# Docpro

[English](README_en.md) | 简体中文

![Local reader](https://img.shields.io/badge/reader-local-blue) ![Markdown](https://img.shields.io/badge/format-Markdown-green) ![KaTeX](https://img.shields.io/badge/math-KaTeX-orange) ![Mermaid](https://img.shields.io/badge/diagrams-Mermaid-red) ![PDF text search](https://img.shields.io/badge/PDF-text%20search-blueviolet)

**三个月后，接手这个项目的人可能就是你。**

Docpro 是一个本地 Markdown 阅读器，也是一套与 AI 助手（Agent）共同维护文档的方法。笔记、研究资料和产品手册留在各自的目录里，打开一个浏览器标签页就能切换阅读。

**你读到的是当前结论，接手的人还能查到当初的依据。** 即使换了会话、模型或工作台，也能从这里继续。

[快速上手](#快速上手) · [看看阅读器](#阅读器预览) · [Agent 指南](docpro/SKILL.md#按任务进入)

## “现在能告诉客户，一次可以导出十万行了吗？”

需求里写着十万行，聊天里有人说“跑通了”，帮助页却还写着一万行。三处都有记录，你却得再查一遍，才能放心回复。

在 Docpro 里，同一件事可以这样写。

> **目前每次最多导出 1 万行。** 10 万行导出已在测试环境通过，尚未上线。现在要导出更多数据，请按日期分批导出。

这段话放在**明线**。测试用的版本和数据、结果出处、上线后要复查的帮助页和示例，留在**暗线**。

| | 明线 · `content/` | 暗线 · `.docpro/` |
| --- | --- | --- |
| 读它时想知道 | 现在能做什么？有哪些限制？ | 凭什么这样说？情况变了还要改哪里？ |
| 放在这里 | 当前约定、关键设计、使用方法、风险 | 原始依据、易混概念的区别、受影响的页面、必要的历史记录 |
| 怎么找到 | 在浏览器里按目录阅读或搜索 | 从主题索引按需找到主文、来源和关联页 |

**少了这条信息，读者会做出不同的决定吗？** 如果会，即使是技术细节，也值得写进明线。暗线默认不进入阅读器，文件权限仍由你管理。

## 换个助手，也能接着做

创建文档工程时，Docpro 把维护指南的入口写进项目的 `AGENTS.md`。新助手按指南查阅主题索引 `docpro/.docpro/index.json`，就能找到当前问题的主要维护页和相关材料。

等十万行导出真正上线，助手可以先核实哪些版本、哪些客户已能使用，再更新主文，逐一复查引用旧上限的帮助页和示例。之前的测试记录依然可查。

**阅读器负责展示原文，维护者和遵循指南的助手负责核实与更新。** 文档留在项目里，可以随 Git 一起管理。换工具时，只要能读这些文件，就能沿用这份知识，无需迁移某个助手的私有记忆。

[明暗线维护方法](docpro/references/method.md) · [主题索引示例](docpro/references/engineering.md#暗线索引)

## 快速上手

**只想读已有笔记？** 在仓库根目录运行下面的命令，把路径换成你的 Markdown 目录。注册信息保存在本机，原目录保持原样，整个过程无需调用 AI 模型。

```sh
python3 docpro/scripts/runtime.py register '/path/to/notes'
```

**想让助手和你一起维护项目？** 把下面的请求发给支持技能的助手。

> 请从 <https://github.com/SimplRev/docpro> 安装 Docpro 技能。

> 用 Docpro 整理当前项目。先从最常被问到的一个问题开始，写清当前结论、依据和待核实的地方，保留原件。完成后给我阅读地址。

重构时默认保留原件。助手会列出确认冗余的文件及去向，由你决定是否删除。

两种用法共用一个本地只读阅读器，支持 Markdown、数学公式、Mermaid 图表、媒体和带文本层的 PDF 搜索。修改原文后，刷新浏览器即可看到变化。

首次构建需要 Python 3.10+、Node.js 22.18+ 和 npm。支持 macOS、Linux 和 Windows。正式启动时，macOS 和 Windows 默认设置当前用户登录后自启，详见[本机运行说明](docpro/references/engineering.md#本机统一运行环境)。

## 从一个项目看到全局

一种简单的用法是再建一个普通的 Docpro 工程，作为个人或团队首页。这里只写跨项目的长期约定、当前重点和各项目入口。比如“上线前由谁验收”写在团队首页，“导出上限是多少”留在产品项目里。

这样，几个项目可以共用一份约定，每个项目也能带着自己的资料独立交接。这种组织方式用现有目录和链接就能搭起来。

## 阅读器预览

![PyCharm 教程中的章节导航、文字高亮和插图](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/reading.png)

![LaTeX 字号示例与对应源码](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/latex.png)

---

项目原创代码及三张 AI 生成的封面采用 [MIT 许可证](LICENSE)，第三方组件保留[各自的许可](docpro/assets/reader/THIRD_PARTY_NOTICES.md)。
