# ICA 小区投资模块 v1.1（候选 · 沙箱）

依据：《ICA 小区投资模块岗位页面与开发任务书》v1.1、交换 Schema v1.1（2026-12-06 19:26 KST）。
签发：2026-12-06 KST，项目负责人批准、INFINITY 总架构师签发；范围为独立功能分支上的五岗页面开发、沙箱测试与验收回传。
正式 PR、合并、部署上线和真实预算释放另行批准。

起点：`main@8a019c51d248bb71f90ad9cc320694ac279dbd09`；开发入口：`ica-v35-0601-wired.html`。
线上入口 `ica-v35-0601.html` 与历史 `INFINITY_OS_ICA_app_V3.3.html` 未改动。

## 首批经营决定

吴所村占位小区（NJ-C01）× NJ-01 × 档期 SIM-D1-D2 × 原 L6 任务 SIM-L6-WSC（目标 SIM-TGT-WSC）。全部业务数字为 ASSUMPTION。

| 岗位 | 正常入口 | 能做的事 |
|---|---|---|
| 美顾 | 原 ICA `ica-v35-0601-wired.html` → 登录 → 路上 → 原任务卡 | 登记社区体验、试吃、自愿跟进（只传引用）、缺货；提交交付。看不到 ROI 与放款 |
| 渠道负责人 | `ou-community-invest.html` → 路上（原门店任务） | 登记线下／线上／O2O 触点及履约节点、承诺、价盘、兑现凭证；不能代录购买 |
| 区域销售运营 | 同上 → 路上（待核清单） | 导入 POS、整批重送、逐行核对／退回；看日、小区、待归属与城市合计及冲突 |
| 财务 | 同上 → 路上（价值预算激励账） | 登记投入、可比基准、漏损；逐项撤证与补回；看增量贡献与缺件岗位 |
| 城市经理 | 同上 → 路上（城市目标 → 小区 → SKU × 档期） | 看目标、已投、已核结果、建议与依据；保存决定、模拟签认；决定、授权、支付分开显示 |

沙箱登录工号：`SIM-BA-01`、`SIM-CH-01`、`SIM-OPS-01`、`SIM-FIN-01`、`SIM-M`（CloudBase 环境 ID 未配置时为 mock 身份，按 `ou-sandbox-data.js` 花名册识别岗位）。

## 文件

| 文件 | 作用 |
|---|---|
| `ou-core.js` | 写入网关（登录岗位、责任范围、任务归属、版本条件、幂等）、POS 投影、评估、签认、四账追溯。浏览器和 Node 通用 |
| `ou-sandbox-data.js` | 花名册、授权登记与测试夹具、04 样例七行、原目标与原任务种子、旧记录 |
| `ou-ui.js` / `ou-ui.css` | 五岗页面渲染（原 ICA 与小区投资入口共用） |
| `../ou-community-invest.html` | 四岗入口页（沿用 ICA「路上／店内／一本账／我的」） |
| `contract/v1.1/` | 交接包 02、03、04、05 原文件 |
| `tests/` | `run_all.sh`、核心验收、05 回归、同分支补验（决定一致性＋原任务书五项）、五岗端到端（Playwright）；`tests/evidence/` 为最近一次运行结果 |

## 打开页面

```bash
python3 -I -m http.server 8765 --directory <仓库根目录>
# 美顾：   http://127.0.0.1:8765/ica-v35-0601-wired.html
# 其他四岗：http://127.0.0.1:8765/ou-community-invest.html
```

GitHub Pages 发布同一路径需另行授权。

## 测试

```bash
bash ou-community/tests/run_all.sh            # 03 原样回放 + 05 回归 + 核心验收与 Schema 校验 + 同分支补验 + 门店与人员增补
bash ou-community/tests/run_all.sh --e2e /tmp/ou_e2e   # 再加五岗端到端与截图
```

## 决定与建议（同分支补验）

城市经理保存决定时，系统按当时的建议检查：采纳建议则理由自动带出建议原文；另选动作须写本人理由，不能沿用建议理由。
每条决定留存当时的系统建议快照（决定事件 evidence 引用 `SIM-SUGG-<决定号>`），「决定历史」可查回当时建议、本人决定、理由、依据与版本。签认只形成模拟经营决定，不触发预算释放。

## 门店与人员两项增补

- 门店链：下单 → 到货 → 库存观察 → 上架陈列 → 补货，挂回同一门店×SKU×档期；每步显示已核／待核、下一步与责任岗位，只引用 POS 原行，进货与库存数量不计净销。库存观察可直接引用巡店盘点快照。
- 实际用人：按原任务与人员编号汇总员工数、人次、工时；同人多项交付只算一名员工，同一时段不重复累计。
- 人力成本：已包含／另行发生（须已核凭证，只计一次）／待核；更正保留原记录与原因。
- 城市经理「门店可购与实际用人 · 下一档候选」：门店缺口、实际用人、已核成本、待核项与一个候选动作。
- 新字段为相对 v1.1 的最小候选差量，见 `contract/v1.2-candidate/SCHEMA_CANDIDATE_DIFF.md`（含现有记录盘点）。

## 已知边界

- GitHub Pages 是静态托管，没有服务端。写入网关在浏览器里执行，生产须由 CloudBase 云函数或城市端执行同一套校验（UNKNOWN）。
- 沙箱底账存在浏览器本机 localStorage，同一浏览器内五岗共享；不同设备之间不同步。
- CloudBase 真实身份、城市端四账、Target Graph、Budget Machine 未接通，回传状态记 UNKNOWN。
- 设备验证为 Playwright Chromium 设备仿真（iPhone 13、iPad Pro 11 竖横），不是 Safari 引擎，也不是真机。

## 回退

只关闭本模块入口，不动原逻辑：

1. 在 `ica-v35-0601-wired.html` 删除三处标注「小区投资 v1.1（增量）」的片段（head 里的样式引用、路上屏的 `#ouIcaTask`、`onLoggedIn` 第一行、文件末尾的脚本段）；或 `git checkout 8a019c51d248bb71f90ad9cc320694ac279dbd09 -- ica-v35-0601-wired.html`。
2. 删除 `ou-community/` 与 `ou-community-invest.html`。
3. 浏览器本机沙箱数据：在「我的 → 清空本机沙箱底账」，或清除 `ou_ica_community_*` 三个 localStorage 键。审计记录随本机沙箱一同保存在该键内。
