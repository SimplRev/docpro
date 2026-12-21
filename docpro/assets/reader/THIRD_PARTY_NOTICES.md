# 阅读器来源与组件许可

本基线提炼自滤清智擎文档工程（2026-11-17内容快照，2026-12-01抽取）。该工程记载的UI源头为用户指定的NLab文档工程及hm-insurance在线教程。保留既有三栏结构、排版和交互；项目品牌、路径与内容配置已分离。代码来源记录不要求后续CSS保持字节不变。

组件锁定版本见package-lock.json，直接依赖的许可文件随构建复制到dist/licenses。项目内容与品牌的使用范围由项目自身决定。

| 组件 | 许可 |
|---|---|
| markdown-it、markdown-it-footnote、Mermaid、Markmap、Vite、vite-plugin-singlefile | MIT |
| [Pele 1.13.0](https://github.com/obsidianmd/pele)（Mermaid 图表的默认渲染器） | MIT © 2026 kepano，完整声明随包保留于 `licenses/pele.txt` |
| markdown-it-task-lists | ISC |
| [markdown-it-mark](https://github.com/markdown-it/markdown-it-mark) 4.0.0（`==高亮==`） | MIT |
| highlight.js | BSD-3-Clause |
| [Tabler Icons 3.57.0 · Outline / Filled](https://github.com/tabler/tabler-icons/tree/v3.57.0)（离线分类图标） | MIT，许可原文如下 |
| DOMPurify | MPL-2.0 OR Apache-2.0 |
| TypeScript | Apache-2.0 |
| [KaTeX](https://github.com/KaTeX/KaTeX) 0.19.1 | [MIT](https://github.com/KaTeX/KaTeX/blob/main/LICENSE) |
| [PDF.js / pdfjs-dist](https://github.com/mozilla/pdf.js) 6.5.438 | [Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE) |

## Tabler Icons

技能附带 npm 官方原包 `@tabler/icons`（`icons/tabler/`）；使用上游索引和 SVG。页面只加载本项目所选图标，不使用远程字体或 CDN。

```text
MIT License

Copyright (c) 2020-2026 Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 公式与 PDF 搜索

- `src/math.ts` 将四种公式定界符交给 KaTeX：`$...$`、`$$...$$`、`\(...\)`、`\[...\]`。接入 `installMath(md)`，并导入 `katex/dist/katex.min.css`；公式与字体随阅读器离线使用，无 CDN 请求。代码示例中的定界符仍按代码显示。
- `scripts/pdf-search.mjs` 参考 [PDF.js 官方 Node 示例](https://github.com/mozilla/pdf.js/blob/master/examples/node/getinfo.mjs)，只在构建期提取文字，不另建 PDF 前端。`buildPdfSearch(files,{cacheDir})` 返回搜索记录、警告和统计；记录保留附件路径及页码，点击后打开原 PDF。CMap 和标准字体直接读本地依赖。
- 缓存位于项目 `.docpro/work/pdf-text-cache/`，以内容 SHA-256 和解析器版本校验，不进入发布包。未变化 PDF 复用文字；更换 PDF 或解析器后重新提取。扫描件暂不自动 OCR，坏文件或需要密码的 PDF 不阻断构建，仍保留原文件预览/下载并明确提示索引失败。PDF 文字层本身缺失或阅读顺序异常时，搜索不能替代原文核验。

## 阅读体验参考

- 滚动条参考 [飞书文档 Day03](https://my.feishu.cn/wiki/CxtZwovRbiJf72kIQflc2Baon8f)：正文采用 15px 窄槽和圆角滑块；目录区悬停露出滑块，滑槽交互时加深。保留 Docpro 的暗金配色与拖动逻辑。

- 行内代码参考本机 Typora **Claude Like** 主题的 `claude-like.css`：砖红色等宽字、浅灰底、细圆边。

- 表格参考 [Carbon 的表头与细分隔分层](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/specifications)，表身保留纸页底色，不引入 Carbon 组件或样式代码。

2026-12-02实际核对：[飞书教程](https://my.feishu.cn/wiki/WVZWw92BHi5TJ6kOZ5EcGiMunec)的横幅与正文宽度、[语雀运维](https://www.yuque.com/ymyw/sre)的代码/导图、[菜鸟 Promise](https://www.runoob.com/js/js-promise.html)的细边框示例区。浅色改版经 Mobbin MCP 查看 [Plain](https://mobbin.com/screens/0bb4fd33-262c-4180-b316-aec4d20f4297)、[Productboard](https://mobbin.com/screens/63fbe68e-2ae6-49b5-9e3c-ef72d386dead) 和 [Hashnode](https://mobbin.com/screens/37af2131-4bd5-4cb2-a888-7abdb45791b8)：采用平铺正文、紧凑文字导航、细分隔与轻量目录。保留自有近白/灰阶/暗金，不复制源站品牌，也不把参考截图放进产品界面。

`src/covers/` 内的《听风》《照水》《观星》为 AI 生成的封面，采用仓库根目录的 MIT 许可证。默认使用《照水》（`water-reflection.png`）。
