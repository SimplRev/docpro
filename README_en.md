# Docpro

English | [简体中文](README.md)

![Local reader](https://img.shields.io/badge/reader-local-blue) ![Markdown](https://img.shields.io/badge/format-Markdown-green) ![KaTeX](https://img.shields.io/badge/math-KaTeX-orange) ![Mermaid](https://img.shields.io/badge/diagrams-Mermaid-red) ![PDF text search](https://img.shields.io/badge/PDF-text%20search-blueviolet)

Docpro is a local, browser-based **Markdown reader** and **documentation tool**. It brings document folders from multiple projects into one reader. For projects you maintain with an agent, **the agent keeps the docs up to date as the project changes**.

Project documentation has two tracks. The **visible track** gives readers the big picture and highlights **what they need to know**. The **background track** complements it with **implementation details, source links, and clarifications**, as well as scripts, resources, and logs.

## Problems Docpro addresses

1. Local projects live in different folders, making it hard to get an overview.
2. Agents can leave docs behind as they work, making it harder for the next agent to pick up where they left off.

## What Docpro does

- Runs a local reader you can open in your browser. Register document folders to switch between them in one place.

  The read-only viewer supports Markdown, math, Mermaid diagrams, media, and text search in PDFs with a text layer.

- Supports two kinds of documentation projects:

  1. **Documents only:** Register an existing folder, such as your notes. Docpro does not create a background track.
  2. **Project documentation:** Ask the agent to start from scratch or reorganize existing docs. It creates a `docpro/` workspace at the project root, sets up both tracks, and **writes the maintenance instructions to `AGENTS.md`**. As the agent works on the project, **it updates both tracks together**.

## How to use Docpro

Ask your agent:

- “Install this skill: https://github.com/SimplRev/docpro”
- “Use Docpro to create or reorganize the documentation for this project.” By default, the agent keeps the originals. When it finishes, it lists any redundant originals and asks whether to delete them.
- “Register this folder of notes, interview prep materials, or other documents with my local Docpro reader.”
- “What's the address of my local Docpro reader?”

As you continue working with the agent, **your project work, reader-facing docs, and background files stay in sync**.

## Required reading for agents

[Docpro CLI guide: register documents, initialize a project, and start the reader](docpro/SKILL.md#按任务进入)

---

Original project code and the three AI-generated covers are provided under the [MIT License](LICENSE); third-party components retain [their respective licenses](docpro/assets/reader/THIRD_PARTY_NOTICES.md).

Reader screenshots

![LaTeX font sizes and the source code below them](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/latex.png)

![A PyCharm tutorial with section navigation, highlights and screenshots](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/reading.png)
