# Docpro

[English](README_en.md) | 简体中文

![Local reader](https://img.shields.io/badge/reader-local-blue) ![Markdown](https://img.shields.io/badge/format-Markdown-green) ![KaTeX](https://img.shields.io/badge/math-KaTeX-orange) ![Mermaid](https://img.shields.io/badge/diagrams-Mermaid-red) ![PDF text search](https://img.shields.io/badge/PDF-text%20search-blueviolet)

Docpro 是一个基于浏览器的本地 **Markdown 阅读器**和**文档组织工具**。它把多个项目的文档汇集到同一个阅读入口。安装、整理和日常维护都可以用自然语言交给 Agent。

## 主要解决的问题

1. 本地项目多、目录分散，缺少统一的阅读入口。
2. 项目决策和依据散落在多次对话中，文档容易过时，交接时需要重新梳理。

## 核心设计

- **明暗双线**　人和 Agent 共享同一份项目事实。明线让读者看清现状、关键决策和理由，暗线为 Agent 补充来源、约束和验证记录。
- **知识独立于工具**　设计决策、研究结论和工程经验随项目保存，独立于 Agent 的私有记忆。更换模型或工作台后仍可复用。
- **关联维护**　每项结论都有主要维护页。Agent 可以从这里追溯原始依据，也能在结论变化时逐一复核引用它的文档。
- **团队知识资产**　事实与假设、决定与建议分别记录。成员交接时，团队既能确认哪些约定仍然有效，也能查到旧结论被修订的原因。

个人或团队可用一份全局总览汇集跨项目的长期约定和各项目入口。具体结论与依据由各项目维护。

## Docpro 的功能

- **本地阅读器**　只读浏览多个项目，支持 Markdown、数学公式、Mermaid 图表、媒体和带文本层的 PDF 搜索。
- **纯文档项目**　直接阅读已有笔记和资料，保留原目录结构，不生成暗线。
- **工程文档项目**　由 Agent 新建或重组项目文档，随项目进展同步更新明暗双线。重组时默认保留原件。

## Docpro 的用法

- “帮我从 <https://github.com/SimplRev/docpro> 安装 Docpro 技能。”
- “帮我用 Docpro 新建或重构当前项目的文档。”
- “帮我把这个笔记目录加入本地 Docpro 阅读器。”
- “告诉我 Docpro 本地阅读器的访问地址。”

[Agent 必读](docpro/SKILL.md#按任务进入)

---

项目原创代码及三张 AI 生成的封面采用 [MIT 许可证](LICENSE)。第三方组件保留[各自的许可](docpro/assets/reader/THIRD_PARTY_NOTICES.md)。

### 阅读器预览

![LaTeX 字号示例与对应源码](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/latex.png)

![PyCharm 教程中的章节导航、文字高亮和插图](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/reading.png)
