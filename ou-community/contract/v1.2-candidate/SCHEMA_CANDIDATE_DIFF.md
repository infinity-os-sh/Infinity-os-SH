# 交换 Schema 相对 v1.1 的最小候选差量（v1.2-candidate）

状态：CANDIDATE，供总架构师核对；未变更正式接口。生成脚本：`make_candidate.py`（由 v1.1 原件生成，只加不改）。
用途：门店与人员两项增补（门店链、实际用人、人工费用处理）。v1.1 已有的事件不受影响，仍按 v1.1 通过校验。

| # | 差量 | 理由 | 对 v1.1 既有数据的影响 |
|---|---|---|---|
| 1 | `eventType` 增加 `storeStep`、`staffing` | v1.1 的十类事件都无法表达下单、到货、库存位置、上架和班次 | 无（只扩枚举） |
| 2 | `storeStep.payload`：`step`（order／arrival／inventory／shelf／replenish）、`orderRef`、`quantity`、`unit`、`location`（backroom／shelf／none／null）、`sourceRef`（原凭证，必填） | 把门店动作挂回同一门店×SKU×档期（`context.node`、`sku`、`period`）；数量只描述货，不计消费者净销 | 无 |
| 3 | `staffing.payload`：`personRef`、`shiftRef`、`activityRef`、`start`、`end`（可空=缺工时）、`deliveryRef`、`sourceRef`（必填） | 按原任务与人员编号汇总员工数、人次、工时；同人同时段只计一次 | 无 |
| 4 | `cost.payload` 增加三个**可选**字段：`laborTreatment`（included／separate／pending）、`includedIn`、`revisionReason` | 区分「外包费已含／另行发生／待核」，更正保留原因 | 无（可选字段；v1.1 cost 行照常有效） |

核验口径（沙箱实现，生产由服务端执行）：
- 门店步骤的「已核」= 区域销售运营在新版本上附 `evidence.access=read` 且 `verifier` 非空、`ownerRole=区域销售运营`。
- 人工行：`included` 不另计；`separate` 须有已核凭证才计入，只计一次；其余为待核。
- 库存观察可由巡店盘点快照（CloudBase `inventory_snapshot`）映射：有货且上架＝货架；有货未上架＝后仓；无货＝none；未采集＝null（UNKNOWN）。

## 现有记录盘点（门店与人员）

| 业务环节 | 现状 | 仓库位置 | 本次处理 |
|---|---|---|---|
| 进货订单 | **缺少接口** | 仓库无订单数据；r97 记 PO NOT_PROVIDED | 沙箱由渠道负责人登记，引用订单凭证编号（ASSUMPTION） |
| 实际到货 | **缺少接口** | 无签收数据 | 同上，引用签收单编号 |
| 库存观察 | **已有可读原记录**（mock 本机） | `infinity-cloudbase/inventory_snapshot.schema.json`；ICA/INF-XD 上报写入 `inf_cb_mock_inventory` | 直接引用快照映射位置，不要求一线重填。门店 ID（`SH_GT_CVS_*` 与 `SIM-WSC`）、SKU（演示 SKU 名与 `NJ-01`）映射缺主数据接口 |
| 后仓数量 | **只有演示状态** | `inf-xd-v6712-0601.html` 写死「后仓 36 瓶」；ICA `S.warehouse` | 不引用；数量为 UNKNOWN 时只看位置 |
| 上架陈列 | 开关为**可读原记录**；陈列照片为演示 | 快照 `on_shelf`、`display_rate`；ICA `S.positions` | 上架凭证由渠道负责人登记、运营核实 |
| 补货动作及结果 | **只有演示状态** | ICA 抢单池「补货」卡片 | 沙箱登记（ASSUMPTION） |
| POS 净销 | **沙箱可读**（ASSUMPTION） | 交接包 04 七行 | 门店链只引用原行，不新增金额 |
| 人员身份 | **可读**（CloudBase mock） | `cloudbase-client.js` 登录 `login_id` | 沿用；真实 HR 主数据缺接口 |
| 班次／考勤 | **只有演示状态** | INF-XD `infxd_visits_YYYY-MM`（有进离店时间，无人员编号） | 沙箱由区域销售运营按班次表登记；正式考勤缺接口 |
| 本人交付 | **沙箱可读** | 本模块 `delivery` 事件 | 沿用 |
| 三类费用账 | **沙箱可读** | 本模块 `cost` 事件（brand／trade／shopper） | 人工处理用候选字段；真实费用凭证缺接口 |
