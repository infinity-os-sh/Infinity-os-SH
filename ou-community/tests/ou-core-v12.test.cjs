// 小区投资 · 门店与人员两项增补（核心层）——三组验收
// ① 门店对照 ② 人员对照 ③ 主管入口（候选动作；原去重、分摊、决定历史仍可追溯）
// 用法：node ou-community/tests/ou-core-v12.test.cjs
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const Core = require('../ou-core.js');
const SB = require('../ou-sandbox-data.js');
const V11 = path.join(__dirname, '..', 'contract', 'v1.1', '02_Schema_v1.1_20261206_1926_KST.json');
const V12 = path.join(__dirname, '..', 'contract', 'v1.2-candidate', '02_Schema_v1.2-candidate.json');
const results = [];
function check(name, expected, actual) { assert.deepEqual(actual, expected, name); results.push(name); }
let tick = 0;
const clock = () => '2026-12-06T23:' + String(Math.floor(tick / 60) % 60).padStart(2, '0') + ':' + String(tick++ % 60).padStart(2, '0') + '+09:00';
const L = Core.createLedger(null, { roster: SB.ROSTER, grants: () => [SB.GRANT_BASE], clock });
SB.seed(Core, L);
const C = SB.CTX, OPS = { person: 'SIM-OPS-01' }, CH = { person: 'SIM-CH-01' }, BA = { person: 'SIM-BA-01' }, FIN = { person: 'SIM-FIN-01' }, CM = { person: 'SIM-M' };
SB.posEvents(Core, 'SIM-OPS-01').forEach(r => L.write(OPS, r));
const ev = (o) => Core.makeEvent(Object.assign({ context: Object.assign({}, C) }, o));
const ctxAt = Object.assign({}, C, { at: '2026-12-06T23:00:00+09:00' });
const verOps = (key) => [{ evidenceId: 'SIM-EVID-STORE', sourceSystem: 'SIM-OPSV', reference: key, objectId: key, window: C.period, asOf: '2026-12-03T10:00:00+08:00', ownerRole: '区域销售运营', access: 'read', version: '1', verifier: 'SIM-OPS-01' }];
const step = (who, role, line, stepName, o) => L.write(who, ev({ id: 'SIM-' + line, sourceSystem: 'SIM-STORE', sourceLine: line, eventType: 'storeStep', actorRole: role, actorPerson: who.person, observedAt: o.at,
  payload: { step: stepName, orderRef: o.orderRef || null, quantity: o.quantity === undefined ? null : o.quantity, unit: o.unit || null, location: o.location === undefined ? null : o.location, sourceRef: o.sourceRef } }));
const verify = (line) => { const cur = L.current('SIM-STORE', line, 'storeStep'), n = Core.clone(cur); n.version = cur.version + 1; n.previousRef = cur.id; n.id = cur.id + '-v' + n.version; n.actorRole = '区域销售运营'; n.actorPerson = 'SIM-OPS-01'; n.evidence = verOps(line); n.submittedAt = null; n.receivedAt = null; return L.write(OPS, n); };
const chain = () => { const c = L.storeChain(C); return { order: c.steps.order.label, arrival: c.steps.arrival.label, where: c.where, next: c.next.what + '｜' + c.next.role, posNet: c.posNet, posLines: c.posLines.length }; };

// ── ① 门店对照 ──
step(CH, '渠道负责人', 'PO-WSC-01', 'order', { at: '2026-11-29T10:00:00+08:00', orderRef: 'SIM-PO-WSC-01', quantity: 24, unit: '瓶', sourceRef: 'SIM-PO-VOUCHER-01' });
const c1 = chain();
check('①-1 只有下单凭证：到货显示待核，下一步补到货凭证', { order: '待核', arrival: '无记录', where: null, next: '补到货凭证（实际到货待核）｜渠道负责人', posNet: 1800, posLines: 6 }, c1);
step(CH, '渠道负责人', 'ARR-WSC-01', 'arrival', { at: '2026-11-30T15:00:00+08:00', orderRef: 'SIM-PO-WSC-01', quantity: 24, unit: '瓶', sourceRef: 'SIM-RECEIPT-WSC-01' });
check('①-2 补到货凭证但未核：下一步核实到货（区域销售运营）', '核实到货｜区域销售运营', chain().next);
verify('PO-WSC-01'); verify('ARR-WSC-01');
// 库存观察直接引用巡店盘点快照（有货 ON、上架 OFF）——不要求一线重填
const snap = { sku: 'NJ-01', scope: { store: 'SH_GT_CVS_001' }, switches: { on_shelf: false, oos_flag: false, display_rate: false }, ts: '2026-12-01T09:30:00+08:00', source_ref: { source: 'sales_rep_input', submission_id: 'SIM-SUB-01', raw_ref: 'inf_cb_mock_inventory#0', app: 'ica-v35' }, reporter: { user_id: 'E_SIM-BA-01', role: 'ICA' } };
check('①-3 快照映射：有货未上架＝后仓', 'backroom', Core.locationFromSnapshot(snap.switches));
step(BA, '美顾', 'INV-WSC-0901', 'inventory', { at: snap.ts, location: Core.locationFromSnapshot(snap.switches), sourceRef: 'inventory_snapshot:' + snap.source_ref.submission_id });
const c3 = chain();
check('①-3 到货已核＋货在后仓、货架缺货：下一步指向上架；净销不变', { order: '已核', arrival: '已核', where: 'backroom', next: '上架（货在后仓、货架缺货）｜渠道负责人', posNet: 1800, posLines: 6 }, c3);
step(CH, '渠道负责人', 'SHELF-WSC-01', 'shelf', { at: '2026-12-01T11:00:00+08:00', quantity: 12, unit: '瓶', location: 'shelf', sourceRef: 'SIM-PHOTO-SHELF-01' });
check('①-4 补入上架凭证：位置更新为货架，待运营核实上架', { where: 'shelf', next: '核实上架凭证｜区域销售运营', posNet: 1800 }, (() => { const c = chain(); return { where: c.where, next: c.next, posNet: c.posNet }; })());
verify('SHELF-WSC-01');
const c4 = L.storeChain(C);
check('①-5 上架已核：已核实到「上架陈列」，下一步看动销', { upTo: 'shelf', next: '维持陈列，看动销｜美顾' }, { upTo: c4.verifiedUpTo, next: c4.next.what + '｜' + c4.next.role });
check('①-6 三次（及之后）都引用同一组 POS 原行，净销不因补证增加；进货／到货数量不计净销', { lines: c1.posLines, net: 1800, ordered: 24, arrived: 24, city: 1800 }, { lines: c4.posLines.length, net: c4.posNet, ordered: c4.quantities.ordered, arrived: c4.quantities.arrived, city: L.projectPOS().city });

// ── ② 人员对照 ──
const shift = (line, person, start, end, act) => L.write(OPS, ev({ id: 'SIM-' + line, sourceSystem: 'SIM-SHIFT', sourceLine: line, eventType: 'staffing', context: Object.assign({}, C), actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01',
  payload: { personRef: person, shiftRef: line, activityRef: act, start, end, deliveryRef: null, sourceRef: 'SIM-SHIFT-SHEET#' + line } }));
shift('SH-BA01-1201', 'SIM-BA-01', '2026-12-01T10:00:00+08:00', '2026-12-01T13:00:00+08:00', 'SIM-ACT-A');
shift('SH-BA01-1202', 'SIM-BA-01', '2026-12-02T10:00:00+08:00', '2026-12-02T13:00:00+08:00', 'SIM-ACT-B');
shift('SH-BA02-1202', 'SIM-BA-02', '2026-12-02T14:00:00+08:00', '2026-12-02T18:00:00+08:00', 'SIM-ACT-B');
let sv = L.staffView(C.task);
check('②-1 两场＋一场：2 名员工、3 人次、10 小时', { employees: 2, visits: 3, hours: 10 }, { employees: sv.employees, visits: sv.visits, hours: sv.hours });
check('②-2 重复提交同一班次：判重复', 'DUPLICATE', shift('SH-BA01-1202', 'SIM-BA-01', '2026-12-02T10:00:00+08:00', '2026-12-02T13:00:00+08:00', 'SIM-ACT-B').result);
shift('SH-BA01-1202-DUP', 'SIM-BA-01', '2026-12-02T11:00:00+08:00', '2026-12-02T12:30:00+08:00', 'SIM-ACT-B');
sv = L.staffView(C.task);
check('②-3 同一工作时段另报一次：不增人数、人次、工时，转待核', { employees: 2, visits: 3, hours: 10, overlap: 'SH-BA01-1202-DUP' }, { employees: sv.employees, visits: sv.visits, hours: sv.hours, overlap: sv.overlaps[0].shift });
// 同一人多项交付只算一名员工
for (const p of ['SIM-BA-01', 'SIM-BA-02']) L.write({ person: p }, ev({ id: 'SIM-DLV-' + p, sourceSystem: 'SIM-ICA', sourceLine: 'DLV-' + p, eventType: 'delivery', actorRole: '美顾', actorPerson: p, payload: { taskRef: C.task, personRef: p, orderRef: null, verdict: 'submitted' } }));
L.write({ person: 'SIM-BA-01' }, ev({ id: 'SIM-DLV-BA01-2', sourceSystem: 'SIM-ICA', sourceLine: 'DLV-SIM-BA-01-2', eventType: 'delivery', actorRole: '美顾', actorPerson: 'SIM-BA-01', payload: { taskRef: C.task, personRef: 'SIM-BA-01', orderRef: 'SIM-TX-NJ-S4', verdict: 'submitted' } }));
check('②-4 同一人两项交付仍是 1 名员工', 2, L.staffView(C.task).employees);
// 人工：外包费已含 → 只展示人数工时；更正为独立已核凭证 → 只有后者新增投入，且只计一次
const finEv = (line, payload, ver, prev, verified, type) => ev({ id: 'SIM-' + line + '-v' + ver, version: ver, previousRef: prev, sourceSystem: 'SIM-FIN', sourceLine: line, eventType: type || 'cost', actorRole: '财务', actorPerson: 'SIM-FIN-01',
  evidence: verified ? [{ evidenceId: 'SIM-EVID-COST', sourceSystem: 'SIM-FIN', reference: line, objectId: line, window: C.period, asOf: '2026-12-04T10:00:00+08:00', ownerRole: '财务', access: 'read', version: String(ver), verifier: 'SIM-FIN-01' }] : [], payload });
[['COST-BRAND', 'brand', 80], ['COST-TRADE', 'trade', 60], ['COST-SHOPPER', 'shopper', 40]].forEach(([l, c, a]) => L.write(FIN, finEv(l, { costLine: l, category: c, amount: a, allocationRef: null }, 1, null, true)));
L.write(FIN, finEv('LABOR-WSC', { costLine: 'LABOR-WSC', category: 'shopper', amount: null, allocationRef: null, laborTreatment: 'included', includedIn: 'COST-SHOPPER（外包促销服务费）', revisionReason: null }, 1, null, true));
check('②-5 外包费已含人工：投入仍 180，人工只展示人数与工时', { cost: 180, state: '已包含（COST-SHOPPER（外包促销服务费））', counted: 0 }, { cost: L.financeInputs(C).cost, state: L.laborView(C)[0].state, counted: L.laborView(C)[0].counted });
L.write(FIN, finEv('LABOR-WSC', { costLine: 'LABOR-WSC', category: 'shopper', amount: 120, allocationRef: null, laborTreatment: 'separate', includedIn: null, revisionReason: '外包合同不含驻店人工，另有劳务费凭证' }, 2, 'SIM-LABOR-WSC-v1', false));
check('②-6 改为另行发生但凭证未核：不新增投入，列为待核', { cost: 180, pending: true, item: '人工费用 LABOR-WSC 是否计入（凭证待核）' }, { cost: L.financeInputs(C).cost, pending: L.laborView(C)[0].pending, item: L.cityView(ctxAt).assessment.missingItems.map(m => m.what).find(x => x.indexOf('人工') === 0) });
L.write(FIN, finEv('LABOR-WSC', { costLine: 'LABOR-WSC', category: 'shopper', amount: 120, allocationRef: null, laborTreatment: 'separate', includedIn: null, revisionReason: '劳务费凭证已核' }, 3, 'SIM-LABOR-WSC-v2', true));
check('②-7 独立已核凭证：只新增 120 一次（180→300）', 300, L.financeInputs(C).cost);
check('②-7 重送同一版本不重复计入', { result: 'DUPLICATE', cost: 300 }, { result: L.write(FIN, finEv('LABOR-WSC', { costLine: 'LABOR-WSC', category: 'shopper', amount: 120, allocationRef: null, laborTreatment: 'separate', includedIn: null, revisionReason: '劳务费凭证已核' }, 3, 'SIM-LABOR-WSC-v2', true)).result, cost: L.financeInputs(C).cost });
check('②-8 更正保留原记录与原因', [[1, 'included', null, null], [2, 'separate', 120, '外包合同不含驻店人工，另有劳务费凭证'], [3, 'separate', 120, '劳务费凭证已核']], L.laborView(C)[0].history.map(h => [h.version, h.treatment, h.amount, h.reason]));

// ── ③ 主管入口：候选动作；原去重、分摊、决定历史仍可追溯 ──
L.projectPOS().lines.filter(l => l.kind === 'sale').forEach((l, i) => L.write(OPS, ev({ id: 'SIM-VER-' + i, sourceSystem: 'SIM-OPSV', sourceLine: 'VER-' + l.key, eventType: 'delivery', context: Object.assign({}, C, { community: null }), actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', evidence: [{ evidenceId: 'SIM-EVID-POS', sourceSystem: 'SIM-POS', reference: l.key, objectId: l.key, window: C.period, asOf: '2026-12-03T10:00:00+08:00', ownerRole: '区域销售运营', access: 'read', version: '1', verifier: 'SIM-OPS-01' }], payload: { taskRef: C.task, personRef: 'SIM-OPS-01', orderRef: l.key, verdict: 'verified' } })));
[['BASE-W1', 600], ['BASE-W2', 700]].forEach(([l, v]) => L.write(FIN, finEv(l, { windowRef: l, netSales: v, comparison: 'eligible', financeBridgeRef: 'SIM-BRIDGE', leakage: 100 }, 1, null, true, 'baseline')));
// 先把重叠班次处理掉：运营判为作废（新版本结束时间与原班次一致视为同一时段，仍不计）——保留待核即可
const nc = L.nextCandidate(ctxAt);
// 建议一致性（接续 845690de）：重叠班次在人工按已核凭证计时不改变费用，只列待核；候选与首屏同为「停止原配置」
check('③-1 门店已上架、人工凭证已核、重叠班次待核 → 候选与首屏同为停止原配置', { action: 'stop', text: '停止原配置', overlapListed: true, overlapMaterial: false }, { action: nc.action, text: nc.text, overlapListed: nc.items.some(x => x.what.indexOf('时段重叠') > 0), overlapMaterial: nc.items.find(x => x.what.indexOf('时段重叠') > 0).material });
check('③-2 主管同屏可见：门店已核到上架、2 名员工 3 人次 10 小时、已核成本 300、待核项', { upTo: 'shelf', staff: [2, 3, 10], cost: 300, overlap: 1 }, { upTo: nc.store.verifiedUpTo, staff: [nc.staff.employees, nc.staff.visits, nc.staff.hours], cost: L.cityView(ctxAt).finance.cost, overlap: nc.staff.overlaps.length });
check('③-3 人工 120 计入后，贡献建议随之变化（+20／−20 → −100／−140，停止原配置）', { gain: [-100, -140], notice: '停止原配置' }, (() => { const a = L.cityView(ctxAt).assessment; return { gain: a.gain, notice: a.notice }; })());
// 门店未上架时，候选指向门店
const L2 = Core.createLedger(null, { roster: SB.ROSTER, grants: () => [SB.GRANT_BASE], clock }); SB.seed(Core, L2);
L2.write(CH, ev({ id: 'SIM-PO2', sourceSystem: 'SIM-STORE', sourceLine: 'PO2', eventType: 'storeStep', actorRole: '渠道负责人', actorPerson: 'SIM-CH-01', observedAt: '2026-11-29T10:00:00+08:00', payload: { step: 'order', orderRef: 'SIM-PO-2', quantity: 24, unit: '瓶', location: null, sourceRef: 'SIM-PO-VOUCHER-2' } }));
check('③-4 门店只有下单时：暂缓追加，并列出门店缺口与岗位', { action: 'wait', store: true }, (() => { const x = L2.nextCandidate(ctxAt); return { action: x.action, store: x.text.indexOf('门店未核实到上架：补到货凭证（实际到货待核）｜渠道负责人') > 0 }; })());
check('③-5 原交易去重仍成立：S4 只计 700，城市 1800', { s4: 700, city: 1800 }, { s4: L.projectPOS().lines.filter(l => l.key === 'SIM-TX-NJ-S4').reduce((a, l) => a + l.amount, 0), city: L.projectPOS().city });
const d = L.draftDecision(CM, { line: 'DEC-V12', ctx: ctxAt, action: 'wait', reason: '门店刚上架、用人有重叠班次待核，先补证再定', basisRefs: ['SIM-EVID-POS', 'SIM-EVID-COST'], authorityRef: 'SIM-AUTH', requestedAmount: 0 });
check('③-6 决定历史仍可追溯当时建议（含人工计入后的建议）', { ok: true, suggestion: '停止原配置', adopted: false }, { ok: d.ok, suggestion: L.decisionHistory(C)[0].suggestion.notice, adopted: L.decisionHistory(C)[0].adopted });

// ── Schema：新事件按 v1.2 候选校验；未用新类型或新字段的事件仍按 v1.1 通过 ──
const ver = (schemaPath, events) => { const v = spawnSync('python3', ['-I', '-c', 'import sys,json\nfrom jsonschema import Draft202012Validator,FormatChecker\ns,ev=json.load(sys.stdin)\nv=Draft202012Validator(s,format_checker=FormatChecker())\nprint(json.dumps([e["id"] for e in ev if not v.is_valid(e)]))'], { input: JSON.stringify([JSON.parse(fs.readFileSync(schemaPath, 'utf8')), events]), encoding: 'utf8' }); if (v.status) throw Error(v.stderr); return JSON.parse(v.stdout); };
const all = L.state.events;
const usesNew = (e) => ['storeStep', 'staffing'].includes(e.eventType) || (e.eventType === 'cost' && ('laborTreatment' in e.payload));
check('S 全部 ' + all.length + ' 条事件通过 v1.2 候选 Schema', [], ver(V12, all));
check('S 未用新类型／新字段的 ' + all.filter(e => !usesNew(e)).length + ' 条事件仍通过 v1.1', [], ver(V11, all.filter(e => !usesNew(e))));
console.log(JSON.stringify({ classification: 'ASSUMPTION', suite: '门店与人员两项增补（核心）', passed: results.length, results }, null, 1));
