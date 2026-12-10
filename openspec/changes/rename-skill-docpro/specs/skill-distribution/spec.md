## ADDED Requirements

### Requirement: 仓库与个人技能命名

独立仓库 MUST 使用 `docpro` 作为技能目录、声明名称、显示名称和调用名，并保持现有项目区块及运行状态可识别。

#### Scenario: 从独立仓库使用

- **WHEN** 用户从仓库安装或调用技能
- **THEN** 技能以 `docpro` 显示和调用，由它生成的项目指南也引用该名称

#### Scenario: 维护已有个人工作区

- **WHEN** 用户更新独立仓库
- **THEN** 现有个人安装 `cfushn_docpro` 不被改名或覆盖，原有项目区块仍可识别
