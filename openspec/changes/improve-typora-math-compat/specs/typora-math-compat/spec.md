## ADDED Requirements

### Requirement: 保留常见 Typora 公式

阅读器 SHALL 渲染同段换行的内联公式，并兼容未分组的粗体上下标、外层 `flalign` / `flalign*`。

#### Scenario: 阅读既有公式

- **WHEN** 已有 Markdown 使用这些写法
- **THEN** 不修改源文档即能渲染，保留公式分行、嵌套表格、颜色及星号的无编号行为

#### Scenario: 原样保留非公式和失败公式

- **WHEN** 用户阅读代码示例、转义字符或不可解析的公式
- **THEN** 代码、转义字符保留原有行为；不可解析的公式保留原文并可诊断
