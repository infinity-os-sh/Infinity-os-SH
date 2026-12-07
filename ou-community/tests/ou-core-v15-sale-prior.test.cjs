// 现场售卖严格事前授权（定点修订，接续 f04656f4）
// 交易固定 2026-12-01 11:30:00 +08:00；签发分别为 11:29:59、11:30:00、11:30:01，其余授权条件均有效
// 仅第一项允许登记模拟交易；后两项拒绝且无新增交易行；POS 净销、决定历史与已释放金额不因拒绝改变
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Core = require('../ou-core.js');
const SB = require('../ou-sandbox-data.js');
const results = [], io = [];
function check(name, expected, actual, input) { assert.deepEqual(actual, expected, name); results.push(name); io.push({ case: name, input: input || null, output: actual }); }
let tick = 0;
const clock = () => '2026-12-07T10:' + String(Math.floor(tick / 60) % 60).padStart(2, '0') + ':' + String(tick++ % 60).padStart(2, '0') + '+09:00';
const L = Core.createLedger(null, { roster: SB.ROSTER, grants: () => [SB.GRANT_BASE], clock, brandNames: SB.BRANDS });
SB.seed(Core, L);
const C = SB.CTX, A = SB.ACTIVITY, EL = { person: 'SIM-EL-01' }, AZ = { person: 'SIM-AUTHZ-01' }, OPS = { person: 'SIM-OPS-01' }, FIN = { person: 'SIM-FIN-01' }, CM = { person: 'SIM-M' };
const ev = (o) => Core.makeEvent(Object.assign({ context: Object.assign({}, C) }, o));
const SOLD = '2026-12-01T11:30:00+08:00';
// 基线：POS、核对、财务、一条已签认的决定
SB.posEvents(Core, 'SIM-OPS-01').forEach(r => L.write(OPS, r));
L.projectPOS().lines.filter(l => l.kind === 'sale').forEach((l, i) => L.write(OPS, ev({ id: 'SIM-VER-' + i, sourceSystem: 'SIM-OPSV', sourceLine: 'VER-' + l.key, eventType: 'delivery', context: Object.assign({}, C, { community: null }), actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', evidence: [{ evidenceId: 'SIM-EVID-POS', sourceSystem: 'SIM-POS', reference: l.key, objectId: l.key, window: C.period, asOf: '2026-12-03T10:00:00+08:00', ownerRole: '区域销售运营', access: 'read', version: '1', verifier: 'SIM-OPS-01' }], payload: { taskRef: C.task, personRef: 'SIM-OPS-01', orderRef: l.key, verdict: 'verified' } })));
[['COST-BRAND', 'brand', 80], ['COST-TRADE', 'trade', 60], ['COST-SHOPPER', 'shopper', 40]].forEach(([l, c, a]) => L.write(FIN, ev({ id: 'SIM-' + l, sourceSystem: 'SIM-FIN', sourceLine: l, eventType: 'cost', actorRole: '财务', actorPerson: 'SIM-FIN-01', evidence: [{ evidenceId: 'SIM-EVID-COST', sourceSystem: 'SIM-FIN', reference: l, objectId: l, window: C.period, asOf: '2026-12-04T10:00:00+08:00', ownerRole: '财务', access: 'read', version: '1', verifier: 'SIM-FIN-01' }], payload: { costLine: l, category: c, amount: a, allocationRef: null } })));
[['BASE-W1', 600], ['BASE-W2', 700]].forEach(([l, v]) => L.write(FIN, ev({ id: 'SIM-' + l, sourceSystem: 'SIM-FIN', sourceLine: l, eventType: 'baseline', actorRole: '财务', actorPerson: 'SIM-FIN-01', evidence: [{ evidenceId: 'SIM-EVID-BASE', sourceSystem: 'SIM-FIN', reference: l, objectId: l, window: C.period, asOf: '2026-12-04T10:00:00+08:00', ownerRole: '财务', access: 'read', version: '1', verifier: 'SIM-FIN-01' }], payload: { windowRef: l, netSales: v, comparison: 'eligible', financeBridgeRef: 'SIM-BRIDGE', leakage: 100 } })));
const ctxAt = Object.assign({}, C, { at: '2026-12-07T10:00:00+09:00' });
L.draftDecision(CM, { line: 'DEC-BASE', ctx: ctxAt, action: 'wait', reason: '', basisRefs: ['SIM-EVID-POS', 'SIM-EVID-COST', 'SIM-EVID-BASE'], authorityRef: 'SIM-AUTH', requestedAmount: 0 });
L.sign(CM, 'DEC-BASE', '2026-12-06', 1);
// 场次与三份授权（仅签发时刻不同）
L.write(EL, ev({ id: 'SIM-ACT-v1', sourceSystem: 'SIM-ICA', sourceLine: 'ACT-WSC-01', eventType: 'activity', actorRole: '消体负责人', actorPerson: 'SIM-EL-01', payload: { activityRef: A.ref, ownerPersonRef: 'SIM-EL-01', theme: A.theme, brandRef: A.brandRef, sellingPoint: A.sellingPoint, placeRef: A.placeRef, scheduledAt: A.scheduledAt, sandboxSaleApprovalRef: null } }));
const ISSUED = { 'AP-1129-59': '2026-12-01T11:29:59+08:00', 'AP-1130-00': '2026-12-01T11:30:00+08:00', 'AP-1130-01': '2026-12-01T11:30:01+08:00' };
Object.keys(ISSUED).forEach(ref => L.write(AZ, ev({ id: 'SIM-' + ref, sourceSystem: 'SIM-AUTHZ', sourceLine: ref, eventType: 'saleApproval', context: Object.assign({}, C, { community: null }), actorRole: '业务授权管理岗', actorPerson: 'SIM-AUTHZ-01',
  payload: { approvalRef: ref, activityRef: A.ref, placeRef: A.placeRef, sku: 'NJ-01', grantedRoles: ['消体负责人'], source: 'SIM-授权来源（ASSUMPTION）', issuedAt: ISSUED[ref], validFrom: '2026-12-01T09:00:00+08:00', validTo: '2026-12-01T17:00:00+08:00', revoked: false } })));
const snap = () => ({ city: L.projectPOS().city, s4: L.projectPOS().lines.filter(l => l.key === 'SIM-TX-NJ-S4').reduce((a, l) => a + l.amount, 0),
  decisions: JSON.stringify(L.decisionHistory(C)), released: L.moneyTrail(C).released, saleRows: L.latest(e => e.eventType === 'onsiteSale').length, saleEvents: L.state.events.filter(e => e.eventType === 'onsiteSale').length });
const before = snap();
function attempt(ref, n) {
  const a = L.activityOf(A.ref), o = Core.clone(a);   // 本场开关指向该授权（与生产一致：开关只是前提，逐笔仍校验）
  o.version = a.version + 1; o.previousRef = a.id; o.id = 'SIM-ACT-v' + o.version; o.submittedAt = null; o.receivedAt = null; o.payload.sandboxSaleApprovalRef = ref;
  L.write(EL, o);
  const pre = snap().saleRows;
  const r = L.write(EL, ev({ id: 'SIM-SALE-' + n, sourceSystem: 'SIM-ICA', sourceLine: 'SALE-PRIOR-' + n, eventType: 'onsiteSale', actorRole: '消体负责人', actorPerson: 'SIM-EL-01', observedAt: SOLD,
    payload: { activityRef: A.ref, approvalRef: ref, tradeLineKey: 'SIM-TX-ONSITE-PRIOR-' + n, amount: 25, placeRef: A.placeRef, soldAt: SOLD } }));
  return { result: r.result, reason: r.reason || null, newSaleRows: snap().saleRows - pre };
}
check('P1 签发 11:29:59 < 交易 11:30:00 → 允许', { result: 'STORED', reason: null, newSaleRows: 1 }, attempt('AP-1129-59', 1), { issuedAt: ISSUED['AP-1129-59'], soldAt: SOLD });
check('P2 签发 11:30:00 = 交易 11:30:00 → 拒绝，无新增交易行', { result: 'REJECTED', reason: '授权须早于交易（签发 2026-12-01T11:30:00+08:00，交易 2026-12-01T11:30:00+08:00）', newSaleRows: 0 }, attempt('AP-1130-00', 2), { issuedAt: ISSUED['AP-1130-00'], soldAt: SOLD });
check('P3 签发 11:30:01 > 交易 11:30:00 → 拒绝，无新增交易行', { result: 'REJECTED', reason: '授权须早于交易（签发 2026-12-01T11:30:01+08:00，交易 2026-12-01T11:30:00+08:00）', newSaleRows: 0 }, attempt('AP-1130-01', 3), { issuedAt: ISSUED['AP-1130-01'], soldAt: SOLD });
const after = snap();
check('P4 交易行：总计 1 行（仅 P1）', { saleRows: 1, saleEvents: 1, keys: ['SIM-TX-ONSITE-PRIOR-1'] }, { saleRows: after.saleRows, saleEvents: after.saleEvents, keys: L.latest(e => e.eventType === 'onsiteSale').map(e => e.payload.tradeLineKey) });
check('P5 同笔 POS 净销、决定历史、已释放金额未因拒绝改变（模拟交易待 POS 原行，不计净销）', { city: before.city, s4: before.s4, decisions: true, released: 0 }, { city: after.city, s4: after.s4, decisions: after.decisions === before.decisions, released: after.released });
check('P6 跨时区等价时刻同样判定（签发 12:30:00+09:00 ＝ 交易 11:30:00+08:00 → 拒绝）', 'REJECTED', (() => {
  L.write(AZ, ev({ id: 'SIM-AP-TZ', sourceSystem: 'SIM-AUTHZ', sourceLine: 'AP-TZ', eventType: 'saleApproval', context: Object.assign({}, C, { community: null }), actorRole: '业务授权管理岗', actorPerson: 'SIM-AUTHZ-01', payload: { approvalRef: 'AP-TZ', activityRef: A.ref, placeRef: A.placeRef, sku: 'NJ-01', grantedRoles: ['消体负责人'], source: 'SIM', issuedAt: '2026-12-01T12:30:00+09:00', validFrom: '2026-12-01T09:00:00+08:00', validTo: '2026-12-01T17:00:00+08:00', revoked: false } }));
  return attempt('AP-TZ', 4).result; })());
if (process.argv[2] === '--io') fs.writeFileSync(process.argv[3], JSON.stringify({ classification: 'ASSUMPTION', soldAt: SOLD, before, after: snap(), cases: io }, null, 1));
console.log(JSON.stringify({ classification: 'ASSUMPTION', suite: '现场售卖严格事前授权（定点修订）', passed: results.length, results }, null, 1));
