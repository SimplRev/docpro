# Docpro

English | [简体中文](README.md)

![Local reader](https://img.shields.io/badge/reader-local-blue) ![Markdown](https://img.shields.io/badge/format-Markdown-green) ![KaTeX](https://img.shields.io/badge/math-KaTeX-orange) ![Mermaid](https://img.shields.io/badge/diagrams-Mermaid-red) ![PDF text search](https://img.shields.io/badge/PDF-text%20search-blueviolet)

Docpro is a local, browser-based **Markdown reader** and **documentation tool**. It brings documents from multiple projects into one reader. With natural language prompts, an agent can install Docpro, organize existing documents, and keep them up to date.

## Problems Docpro addresses

1. Local projects are scattered across folders, making it hard to get an overview.
2. Decisions and their rationale are spread across conversations. Documentation falls behind, and each handoff requires someone to reconstruct the context.

## Design principles

- **Two documentation tracks** — People and agents work from the same facts. The reader-facing track explains the current state, key decisions, and rationale. The background track gives agents the sources, constraints, and verification records.
- **Tool independence** — Design decisions, research findings, and engineering lessons stay with the project, independent of an agent’s private memory. Teams can reuse them across models and workspaces.
- **Linked documentation** — Each conclusion has a primary page. Agents can trace a conclusion to its sources. When the conclusion changes, they can review the documents that cite it.
- **Shared team knowledge** — The documentation distinguishes facts from hypotheses and decisions from proposals. New team members can see which agreements still apply and why earlier conclusions changed.

Individuals and teams can use a single overview to collect long-term agreements and links across projects. Each project retains its own conclusions and supporting evidence.

## What Docpro does

- **Local reader** — Browse multiple projects in a read-only view with Markdown, math, Mermaid diagrams, media, and full-text search in PDFs with a text layer.
- **Documents only** — Read existing notes and reference material in their original folders without adding a background track.
- **Project documentation** — An agent creates or reorganizes documentation and updates both tracks as the project evolves. Reorganization preserves the originals by default.

## How to use Docpro

- “Install the skill from <https://github.com/SimplRev/docpro>.”
- “Use Docpro to create or reorganize the documentation for this project.”
- “Add this notes folder to my local Docpro reader.”
- “Give me the address of my local Docpro reader.”

[Required reading for agents](docpro/SKILL.md#按任务进入)

---

The [MIT License](LICENSE) covers the original code and three AI-generated covers. Third-party components retain [their respective licenses](docpro/assets/reader/THIRD_PARTY_NOTICES.md).

### Reader screenshots

![LaTeX font sizes and the source code below them](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/latex.png)

![A PyCharm tutorial with section navigation, highlights and screenshots](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/reading.png)
