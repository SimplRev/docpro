## ADDED Requirements
### Requirement: Authorized move repair
维护命令 MUST 仅修复明确授权且可核验的工程引用。
#### Scenario: Preview
- **WHEN** 唯一映射涉及正文、索引和导航
- **THEN** 逐处预览且不写入
#### Scenario: Uncertain meaning
- **WHEN** 拆分、含义改变、缺章节或越界
- **THEN** 报告原因且不改该引用
#### Scenario: Execute
- **WHEN** 已授权且预览仍有效
- **THEN** 修复入链和移动页相对路径，保留语义及无关字节并复查
### Requirement: Recoverable updates
写入 MUST 保护预览后的编辑并可恢复。
#### Scenario: Stale
- **WHEN** 目标或来源改变
- **THEN** 拒绝过期预览
#### Scenario: Interrupted
- **WHEN** 部分文件已写入
- **THEN** 可恢复本轮修改，后续编辑冲突时拒绝覆盖
#### Scenario: Save at the replacement boundary
- **WHEN** 执行或撤回在最后核验后遇到并发保存
- **THEN** 保留实际移出的版本，冲突须明确报错并定位恢复材料
#### Scenario: Destination recreated
- **WHEN** 移出后目标路径再次出现
- **THEN** 保留新文件，拒绝覆盖；缺少排他创建能力时拒绝写入
