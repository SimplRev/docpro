## Context
1.4.1 对 Purpose 过短返回 WARNING 和 valid=false。
## Goals / Non-Goals
保留失败证据，不放宽退出码和总数校验。
## Decisions
严格模式将 WARNING 和 ERROR 都计为阻断，INFO 不阻断。
## Risks / Trade-offs
仅限已锁版本，若协议改变继续拒绝。
