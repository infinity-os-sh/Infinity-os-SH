# 交换 Schema 候选差量 v1.3-candidate（消体负责人一场）

依据：《消体负责人最小开发任务书与 Schema 差量》v0.2 CANDIDATE（2026-12-07 09:12 KST），签发 2026-12-07 09:20 KST。
生成：`make_candidate_v13.py`，在 `v1.2-candidate` 上只加不改。旧事件照原合同读取：e414db35 的 67 条端到端事件在 v1.3 下仍全部有效；未用新类型或新字段的事件仍通过 v1.1。

| # | 差量 | 写入岗位（网关校验） |
|---|---|---|
| 1 | `eventType` 增加 `activity`、`recall`、`attribution`、`saleApproval`、`onsiteSale` | 见下 |
| 2 | `activity.payload`：`activityRef`、`ownerPersonRef`、`theme`、`brandRef`、`sellingPoint`、`placeRef`、`scheduledAt`（带时区）、`sandboxSaleApprovalRef`（可空，默认关闭） | 消体负责人本人；须为原任务分派人；同场只有一位负责人（唯一 A） |
| 3 | `recall.payload`：`respondentRef`（`^R-`，匿名）、`stage`（`onSiteUnaided`／`followUp`）、`plannedAt`、`actualAt`、`promptMode`、`answeredBy`（恒为 `resident`）、`brandAnswer`／`statedBrand`、`pointAnswer`／`statedPoint`、`brandResult`、`pointResult`（`recalled`／`notRecalled`／`UNKNOWN`）、`proofRef`、`status`（`active`／`withdrawn`） | 美顾、消体负责人记录；区域销售运营核验、核定卖点、撤回 |
| 4 | `attribution.payload`：`activityRef`、`tradeLineKey`、`proofRef`、`state`（`pending`／`verified`／`withdrawn`） | 负责人或渠道负责人提议；只有区域销售运营能核定、撤证 |
| 5 | `saleApproval.payload`：`approvalRef`、`activityRef`、`placeRef`、`sku`、`grantedRoles`、`source`、`issuedAt`、`validFrom`、`validTo`、`revoked` | 业务授权管理岗（沙箱模拟） |
| 6 | `onsiteSale.payload`：`activityRef`、`approvalRef`、`tradeLineKey`、`amount`、`placeRef`、`soldAt` | 负责人或美顾；逐笔按授权校验 |
| 7 | 可选字段：`delivery.activityRef`；`experience.visitorCount`、`sampleQty`、`sampleUnit`、`memberRef`；`channel.availability`、`validUntil`；`channel.purchaseEntry`、`addressChecked`（2026-12-07 补登：吴所村第 3 版 e5dc1063 已写入这两个字段） | 原岗位 |

网关规则（沙箱实现；生产须在服务端执行同一套）：

- **交付**：只能提交本人交付，不能替同事报。核验和退回只能由区域销售运营做，核验人与提交人相同时拒绝；负责人不得自验。
- **场次完成**：由已核交付推导，即负责人交付已核、本场其余已提交交付全部已核。与购买、入会、反馈无关。
- **记忆反馈**：
  - 结果由居民原话推导：说出的品牌名与目标一致记 `recalled`，与目标不一致记 `notRecalled`；只说「记得品牌」不给名称记 `UNKNOWN`；明确说想不起记 `notRecalled`；拒答或未回答记 `UNKNOWN`。
  - 说出的卖点，由区域销售运营核定。
  - 记在「当场无提示」的必须是无提示作答。
  - 复访另起一条，不能覆盖当场记录；未复访时两项结果都是 `UNKNOWN`。
  - 受访者编号不能是员工编号。
  - 撤回后结果为 `UNKNOWN`，原版本保留。
- **活动归属**：只有已核的关联才投影进本场，并按本场档期取 POS 原行净额；其他档期的退款单列为轨迹。渠道净销只读引用 POS，归属不作为企业净增量。
- **现场售卖**：逐笔依次检查——授权存在、未撤销、本场、地点、SKU、岗位、**严格事前签发（签发时刻必须早于交易时刻，同时或晚于都拒绝，按绝对时刻比较，提示「授权须早于交易」）**、有效时段，最后检查本场是否已引用这份授权开启。（2026-12-07 10:0x KST 定点修订：原来只拦「签发晚于交易」，同时签发会被放行。）销售事实仍以 POS 原行为准：模拟交易只记为「待 POS 原行」，不计净销。
