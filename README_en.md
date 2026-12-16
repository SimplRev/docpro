# Docpro

English | [简体中文](README.md)

![Local reader](https://img.shields.io/badge/reader-local-blue) ![Markdown](https://img.shields.io/badge/format-Markdown-green) ![KaTeX](https://img.shields.io/badge/math-KaTeX-orange) ![Mermaid](https://img.shields.io/badge/diagrams-Mermaid-red) ![PDF text search](https://img.shields.io/badge/PDF-text%20search-blueviolet)

**Three months from now, the person taking over this project might be you.**

Docpro brings Markdown folders from different projects into one local reader. It also gives you and your AI agents a way to maintain those docs together. Your notes, research and manuals stay in their own folders, a browser tab away.

**You get the current answer. Whoever picks up the work can trace it back to the evidence.** That still works after you start a fresh chat, switch models or move to a different tool.

[Quick start](#quick-start) · [Reader screenshots](#reader-screenshots) · [Agent guide](docpro/SKILL.md#按任务进入)

## “Can we tell customers they can export 100,000 rows yet?”

The spec says 100,000. Someone in chat said the test passed. The help page still says 10,000. You have three records and a customer waiting for an answer.

Here’s how you might document that decision in Docpro.

> **The current limit is 10,000 rows per export.** We tested 100,000 rows in staging. That change has yet to ship. For larger exports, split the data by date.

That paragraph goes in the **reader-facing docs**. The test build, dataset, results and a list of pages to revisit at launch go in the **supporting notes**.

| | Reader-facing docs · `content/` | Supporting notes · `.docpro/` |
| --- | --- | --- |
| Question | What can I do today? What are the limits? | What supports that answer? What else changes if it’s updated? |
| Contents | Decisions, key design choices, instructions and risks | Sources, clarifications, affected pages and relevant history |
| Entry point | Browse or search in the reader | Follow the topic index to the main page, evidence and related docs |

**Would leaving this detail out change someone’s decision?** If so, put it in the reader-facing docs, however technical it is. The reader omits supporting notes by default. You still control file permissions.

## Pick up where another agent left off

When you set up project docs, Docpro adds a starting point to the project’s `AGENTS.md`. From there, an agent can use `docpro/.docpro/index.json` to find the main page for a topic, its supporting material, sources and related pages.

When the higher limit ships, the next agent knows what to check. Confirm which release and customers it applies to, update the main page, then revisit the help page and examples that cite the old limit. The earlier test remains traceable, and readers get the current answer.

**The reader displays your files. You and agents following the guide verify and update them.** The files stay with your project and can travel with it in Git. Anyone with access can use them, even in a different tool or a fresh session with no chat history.

[How to maintain both tracks](docpro/references/method.md) · [Example topic index](docpro/references/engineering.md#暗线索引)

## Quick start

**Already have a folder of notes?** Run this from the repository root, replacing the path with your Markdown folder. Registration stays local, leaves the folder untouched and requires no AI model.

```sh
python3 docpro/scripts/runtime.py register '/path/to/notes'
```

**Want an agent to help maintain a project?** Send these requests to an agent that supports skills.

> Install the Docpro skill from <https://github.com/SimplRev/docpro>.

> Use Docpro to organize this project’s docs. Start with the question people ask most often. Record the current answer, its sources and what still needs checking. Keep the originals and send me the reader link.

When reorganizing docs, the agent keeps the originals by default and lists redundant files alongside their new locations. You decide what to delete.

Both modes use one local, read-only browser interface for Markdown, math, Mermaid diagrams, media and text search in PDFs with a text layer. Refresh the page after editing a file.

The first build requires Python 3.10+, Node.js 22.18+ and npm. Docpro runs on macOS, Linux and Windows. On macOS and Windows the regular reader sets up automatic startup at login by default. See [local runtime details](docpro/references/engineering.md#本机统一运行环境).

## See across projects

You can use an ordinary Docpro project as a personal or team home page. Keep shared decisions, current priorities and links to individual projects there. For example, the team page says who signs off on a release. The product docs tell you how many rows you can export.

This arrangement takes just folders and links. Teams can share one policy while each project keeps the context someone needs to take it over.

## Reader screenshots

![A PyCharm tutorial with section navigation, highlights and screenshots](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/reading.png)

![LaTeX font sizes and the source code below them](https://raw.githubusercontent.com/calmplay/obnet-picbed/2c219bd109648e13b766cdd6279b707874fe3a77/img/docpro/latex.png)

---

The [MIT License](LICENSE) covers the original code and three AI-generated covers. Third-party components retain [their respective licenses](docpro/assets/reader/THIRD_PARTY_NOTICES.md).
