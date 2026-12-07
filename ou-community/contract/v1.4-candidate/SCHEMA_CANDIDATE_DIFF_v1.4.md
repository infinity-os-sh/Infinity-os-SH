# v1.4-candidate 差量（吴所村 v0.2 区域投入 · 费用归属份额）

依据：ICA_吴所村区域投入_ClaudeCode任务书_v0.2（签发 2026-12-07 KST）§2；生成器 `make_candidate_v14.py`（基于 v1.3-candidate，只加不改，已核对去掉新增项后与 v1.3 完全一致）。

| # | 变化 | 写入岗位 |
|---|---|---|
| 1 | `cost.payload` 可选：`purpose`（进货／陈列／动销）、`payerRef`（公司／零售商／其他／待核）、`beneficiaryRef` | 财务 |

沿用：份额以 `allocationRef` 指向原费用行；更正原因沿用既有 `revisionReason`；受益门店默认取 `context.node`，但只有店别凭证（`objectId`＝该门店、`window`＝本档、已核）才算已归属；默认节点不能自动生成归属。

未纳入（待签）：任务书列出的 `allocationLineId`、`beneficiaryType`、`allocatedAmount`、`basisRef` 暂用现有字段承载（`costLine`、`context.node`／活动 ID、`amount`、`evidence`），未新增同义字段。
