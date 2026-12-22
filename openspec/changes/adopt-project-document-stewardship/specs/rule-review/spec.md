## MODIFIED Requirements

### Requirement: Recheck and handoff

维护流程 SHALL 绑定来源与范围版本，由 Agent 逐段核实。已有授权和明确依据足够时静默处理，只有必须由人决定的分歧或授权才合并请示。

#### Scenario: Source changes
- **WHEN** 提供上次指纹后来源或授权范围改变，即使候选相同
- **THEN** 旧判断失效，按最新范围重新核实

#### Scenario: Partial resolution
- **WHEN** 两处误导指令只有一处解决
- **THEN** 仅撤下已解决的提示，另一处保留问题和依据供交接

#### Scenario: Decision required
- **WHEN** 同一例外影响多段且存在两种无法判定的执行方式
- **THEN** 保留原稿，一次给出依据、建议、选项和各自影响，条件未变不重复询问
