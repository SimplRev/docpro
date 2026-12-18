## Why
官方严格校验仅有警告也会失败。只读复核误报 unexpected-output，丢失查询结果。
## What Changes
- 识别严格模式下的警告失败，继续拒绝自相矛盾的结果。
## Capabilities
### New Capabilities
- `strict-warnings` 官方严格校验警告。
### Modified Capabilities
无。
## Impact
仅限本地只读复核入口与测试。
