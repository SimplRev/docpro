## ADDED Requirements

### Requirement: 文件夹和焦点历史

阅读器 SHALL 让文件夹展开或折叠而不换正文，项目切换不沿用整树展开状态。

#### Scenario: 进入另一项目

- **WHEN** 打开另一项目
- **THEN** 恢复焦点文档且仅展开其祖先

#### Scenario: 重选当前项目

- **WHEN** 选择已打开的项目
- **THEN** 刷新原文但保持焦点文档与当前目录展开状态

#### Scenario: 清空焦点历史

- **WHEN** 清空焦点历史
- **THEN** 阅读器返回首页且清除展开记录
