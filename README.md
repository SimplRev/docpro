# Docpro

[English](README_en.md) | 简体中文

![Local reader](https://img.shields.io/badge/reader-local-blue) ![Markdown](https://img.shields.io/badge/format-Markdown-green) ![KaTeX](https://img.shields.io/badge/math-KaTeX-orange) ![Mermaid](https://img.shields.io/badge/diagrams-Mermaid-red) ![PDF text search](https://img.shields.io/badge/PDF-text%20search-blueviolet)

Docpro 是一个基于浏览器的本地 **Markdown 阅读器**和**文档组织工具**。它把多个项目的文档目录放进同一个阅读入口, **项目更新时, 自动同步更新文档**。

文档分**"明/暗"**双线, **"明"线是可见的阅读文档**, 侧重全局框架, 突出**人类关心的阅读重点**; **"暗"线是"明"线的互补**, 主要存放人类不关心的细节补充(如**技术实现, 引用链接, 消歧信息**等), 以及一些脚本, 资源, 日志记录等。

## 主要解决的问题

1. 本地项目多且分散各地, 缺乏总览途径
2. 使用agent工作时, 缺乏文档意识, 同步与交接困难

## docpro 的功能

- 提供本地阅读器服务, 在浏览器访问打开, 将不同的文档目录注册即可切换浏览.

  阅读器是只读的, 它支持 Markdown、公式、Mermaid、媒体和带文本层的 PDF 搜索

- 支持两类文档项目

  1. 纯文档项目: 此类不会生成"暗线" (比如我们已有的笔记目录);
  2. 工程文档项目: 由已有项目的文档重构或新建而来, 当用户要求创建时, agent会将项目当前已有文档重新组织, 在项目根目录下重建为一个包含"明/暗"线的docpro目录(工作区), 并将文档**工作指南写入AGENTS.md**, 未来agent在工作时, **会自动同步docpro文档工程, 且"明/暗"线是同步更新的**.

## docpro 的用法

- "帮我安装这个skill: https://github.com/SimplRev/docpro"
- "帮我用docpro新建(或重构)当前项目文档工程"（重构时默认保留原件，完成后列出冗余原件，询问是否删除。）
- "帮我将这个笔记/面试资料/文档目录, 注册到我本地docpro阅读器"
- "告诉我docpro的本地阅读器访问地址"
- 后续使用, `你的工作 & 明线文档 & 暗线文件` 将**始终同步**

## Agent 必读

[Docpro CLI 指南：注册文档、初始化工程与启动阅读器](docpro/SKILL.md#按任务进入)

---

项目原创代码及三张 AI 生成的封面采用 [MIT 许可证](LICENSE)，第三方组件保留[各自的许可](docpro/assets/reader/THIRD_PARTY_NOTICES.md)。

阅读器页面demo

![LaTeX 字号示例与对应源码](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/latex.png)

![PyCharm 教程中的章节导航、文字高亮和插图](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/reading.png)
