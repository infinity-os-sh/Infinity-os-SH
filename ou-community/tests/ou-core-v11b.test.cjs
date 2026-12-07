// 小区投资 v1.1 · 同分支补验（核心层）
// ① 决定与建议一致性（DEC-60 问题）② 原任务书五项：同店两小区、共享费用分摊、多人交付、目标按时点、跨档退款
// 用法：node ou-community/tests/ou-core-v11b.test.cjs [Schema 路径]
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const Core = require('../ou-core.js');
const SB = require('../ou-sandbox-data.js');
const schemaPath = process.argv[2] || path.join(__dirname, '..', 'contract', 'v1.1', '02_Schema_v1.1_20261206_1926_KST.json');
const results = [];
function check(name, expected, actual) { assert.deepEqual(actual, expected, name); results.push(name); }
let tick = 0;
const clock = () => '2026-12-06T22:' + String(Math.floor(tick / 60) % 60).padStart(2, '0') + ':' + String(tick++ % 60).padStart(2, '0') + '+09:00';
const grants = () => [SB.GRANT_BASE];
function fresh() {
  const L = Core.createLedger(null, { roster: SB.ROSTER, grants, clock }); SB.seed(Core, L);
  const OPS = { person: 'SIM-OPS-01' };
  SB.posEvents(Core, 'SIM-OPS-01').forEach(r => L.write(OPS, r));
  return L;
}
const C = SB.CTX, OPS = { person: 'SIM-OPS-01' }, FIN = { person: 'SIM-FIN-01' }, CM = { person: 'SIM-M' };
const ev = (o) => Core.makeEvent(Object.assign({ context: Object.assign({}, C) }, o));
const evid = (id, ref, who, role) => ({ evidenceId: id, sourceSystem: 'SIM-' + role, reference: ref, objectId: ref, window: C.period, asOf: '2026-12-04T10:00:00+08:00', ownerRole: role, access: 'read', version: '1', verifier: who });
function verifyAll(L) {
  L.projectPOS().lines.filter(l => l.kind === 'sale').forEach((l, i) => L.write(OPS, ev({ id: 'SIM-VER-' + i, sourceSystem: 'SIM-OPSV', sourceLine: 'VER-' + l.key, eventType: 'delivery', context: Object.assign({}, C, { community: null }), actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', evidence: [evid('SIM-EVID-POS', l.key, 'SIM-OPS-01', '区域销售运营')], payload: { taskRef: C.task, personRef: 'SIM-OPS-01', orderRef: l.key, verdict: 'verified' } })));
}
function finance(L) {
  [['COST-BRAND', 'brand', 80], ['COST-TRADE', 'trade', 60], ['COST-SHOPPER', 'shopper', 40]].forEach(([l, c, a]) => L.write(FIN, ev({ id: 'SIM-' + l, sourceSystem: 'SIM-FIN', sourceLine: l, eventType: 'cost', actorRole: '财务', actorPerson: 'SIM-FIN-01', evidence: [evid('SIM-EVID-COST', l, 'SIM-FIN-01', '财务')], payload: { costLine: l, category: c, amount: a, allocationRef: null } })));
  [['BASE-W1', 600], ['BASE-W2', 700]].forEach(([l, v]) => L.write(FIN, ev({ id: 'SIM-' + l, sourceSystem: 'SIM-FIN', sourceLine: l, eventType: 'baseline', actorRole: '财务', actorPerson: 'SIM-FIN-01', evidence: [evid('SIM-EVID-BASE', l, 'SIM-FIN-01', '财务')], payload: { windowRef: l, netSales: v, comparison: 'eligible', financeBridgeRef: 'SIM-BRIDGE', leakage: 100 } })));
}
const ctxAt = Object.assign({}, C, { at: '2026-12-06T22:00:00+09:00' });
const BASIS = ['SIM-EVID-POS', 'SIM-EVID-COST', 'SIM-EVID-BASE'];

// ── ① DEC-60：动作与理由一致；另选须本人理由；历史可查回当时建议 ──
{
  const L = fresh(); verifyAll(L); finance(L);
  const cv = L.cityView(ctxAt);
  check('D0 当前建议：暂缓追加 → 先补证', { notice: '暂缓追加｜跨线或保本', action: 'wait' }, { notice: cv.assessment.notice, action: cv.assessment.suggestedAction });
  check('D0 复现 DEC-60：另选同规模再试却沿用「先补证」类理由 → 现在被拦', '另选「同规模再试」不能沿用系统建议的理由，请写本人理由',
    L.draftDecision(CM, { line: 'DEC-X', ctx: ctxAt, action: 'repeat', reason: Core.adoptionReason(cv.assessment.notice), basisRefs: BASIS, authorityRef: 'SIM-AUTH', requestedAmount: 180 }).reason);
  check('D0 另选动作理由为空 → 被拦', '另选「同规模再试」须写本人理由',
    L.draftDecision(CM, { line: 'DEC-Y', ctx: ctxAt, action: 'repeat', reason: '', basisRefs: BASIS, authorityRef: 'SIM-AUTH', requestedAmount: 180 }).reason);
  // 例一：采纳建议
  const a = L.draftDecision(CM, { line: 'DEC-1', ctx: ctxAt, action: 'wait', reason: '', basisRefs: BASIS, authorityRef: 'SIM-AUTH', requestedAmount: 0 });
  check('D1 采纳建议：动作＝建议，理由自动带出建议原文', { ok: true, adopted: true, action: 'wait', reason: '采纳系统建议：暂缓追加｜跨线或保本' }, { ok: a.ok, adopted: a.adopted, action: a.event.payload.action, reason: a.event.payload.reason });
  const s1 = L.sign(CM, 'DEC-1', '2026-12-06', 1);
  check('D1 签认后不放款', { ok: true, released: false, trailReleased: 0, payment: null }, { ok: s1.ok, released: s1.released, trailReleased: L.moneyTrail(C).released, payment: L.moneyTrail(C).payment });
  // 例二：另选动作，写本人理由
  const own = '吴所村 O2O 复购已起，同规模再试一档，同时补可比基准原件';
  const b = L.draftDecision(CM, { line: 'DEC-2', ctx: ctxAt, action: 'repeat', reason: own, basisRefs: BASIS, authorityRef: 'SIM-AUTH', requestedAmount: 180 });
  check('D2 另选动作可保存本人理由', { ok: true, adopted: false, reason: own }, { ok: b.ok, adopted: b.adopted, reason: b.event.payload.reason });
  check('D2 决定事件引用当时的系统建议快照', 'SIM-SUGG-DEC-2', b.event.evidence[0].evidenceId);
  const s2 = L.sign(CM, 'DEC-2', '2026-12-06', 1);
  // 之后财务撤掉投入：当前建议变了，历史里仍是当时建议
  const cur = L.current('SIM-FIN', 'COST-TRADE', 'cost'), n = Core.clone(cur); n.version = 2; n.previousRef = cur.id; n.id = cur.id + '-v2'; n.submittedAt = null; n.receivedAt = null; n.payload.amount = null; L.write(FIN, n);
  const h = L.decisionHistory(C).find(x => x.line === 'DEC-2');
  check('D2 历史查回：当时建议、本人决定、理由、依据、版本', {
    suggestion: '暂缓追加｜跨线或保本', suggestedAction: 'wait', action: 'repeat', adopted: false, reason: own, basisRefs: BASIS, gain: [20, -20], states: ['submitted', 'approved'] }, {
    suggestion: h.suggestion.notice, suggestedAction: h.suggestedAction, action: h.action, adopted: h.adopted, reason: h.reason, basisRefs: h.basisRefs, gain: h.suggestion.gain, states: h.versions.map(v => v.state) });
  check('D2 当前建议已因撤证改变，历史不被覆盖', true, L.cityView(ctxAt).assessment.notice.indexOf('本档投入核销原件') > 0 && h.suggestion.notice === '暂缓追加｜跨线或保本');
  check('D2 签认后不放款', { ok: true, released: false, trailReleased: 0 }, { ok: s2.ok, released: s2.released, trailReleased: L.moneyTrail(C).released });
  var decEvents = L.state.events;
  module.exports = { decEvents };
}

// ── ②-1 同店服务两个小区：城市净销只计一次 ──
{
  const L = fresh(), p = L.projectPOS();
  check('V1 门店 SIM-WSC 同时服务目标小区、其他小区与待归属：门店合计＝城市合计＝1800', { node: 1800, city: 1800, communities: { 'NJ-C01': 1200, 'SIM-OTHER': 200, '待归属': 400 } }, { node: p.nodes['SIM-WSC'].city, city: p.city, communities: p.nodes['SIM-WSC'].communities });
  const dup = SB.posEvents(Core, 'SIM-OPS-01')[0]; dup.id = 'SIM-E1-C02'; dup.sourceSystem = 'SIM-POS-C02'; dup.sourceLine = 'SRC-1-C02'; dup.context.community = 'NJ-C02';
  L.write(OPS, dup);
  const q = L.projectPOS();
  check('V1 同一笔成交又被另一小区报一次：城市仍1800，转归属冲突待核', { city: 1800, conflict: { key: 'SIM-TX-NJ-S1', old: 'NJ-C01', incoming: 'NJ-C02', state: '待核', kind: '归属冲突' } }, { city: q.city, conflict: q.conflicts.find(c => c.kind === '归属冲突') });
}

// ── ②-2 共享陈列费：分摊额＋待分摊余额＝原费用（下一档 SIM-D3-D4，不影响本档决定） ──
{
  const L = fresh();
  const nxt = Object.assign({}, C, { period: 'SIM-D3-D4' });
  const cost = (line, community, amount, alloc) => ev({ id: 'SIM-' + line, sourceSystem: 'SIM-FIN', sourceLine: line, eventType: 'cost', context: Object.assign({}, nxt, { community }), actorRole: '财务', actorPerson: 'SIM-FIN-01', payload: { costLine: line, category: 'trade', amount, allocationRef: alloc } });
  L.write(FIN, cost('SHARED-DISPLAY-WSC', null, 300, null));
  L.write(FIN, cost('ALLOC-WSC-C01', 'NJ-C01', 120, 'SHARED-DISPLAY-WSC'));
  L.write(FIN, cost('ALLOC-WSC-C02', 'NJ-C02', 90, 'SHARED-DISPLAY-WSC'));
  const v = L.allocationView('SHARED-DISPLAY-WSC');
  // v0.2 签发口径：旧沙箱分摊行无归属依据 → 历史申报／待核，从已核归属剔除；原费用仍计一次
  check('V2 当前口径：两条旧分摊行列为历史申报／待核，已核归属 0，待归属 300', { total: 300, allocated: {}, unallocated: 300, legacyDeclared: { 'NJ-C01': 120, 'NJ-C02': 90 }, evidenceComplete: false, fullyAllocated: false, state: '平衡（含待核份额）' },
    { total: v.total, allocated: v.allocated, unallocated: v.unallocated, legacyDeclared: v.legacyDeclared, evidenceComplete: v.evidenceComplete, fullyAllocated: v.fullyAllocated, state: v.state });
  const lv = L.allocationView('SHARED-DISPLAY-WSC', { basis: 'legacy' });
  check('V2 旧口径可查：分摊 120＋90，余额 90，合计＝300，并提示口径', { allocated: { 'NJ-C01': 120, 'NJ-C02': 90 }, unallocated: 90, sum: 300, basis: '旧口径（历史申报份额按原沙箱读法计入；证据未核）' }, { allocated: lv.allocated, unallocated: lv.unallocated, sum: lv.allocatedSum + lv.unallocated, basis: lv.basis });
  check('V2 下一档本小区按旧口径计 120（共享原费用不重复计入），并标出证据状态', { cost: 120, legacy: [{ line: 'ALLOC-WSC-C01', amount: 120, note: '旧口径计入：历史申报份额，归属证据待核' }] }, { cost: L.financeInputs(nxt).cost, legacy: L.financeInputs(nxt).legacyShares });
  check('V2 本档（SIM-D1-D2）投入不受影响', null, L.financeInputs(C).cost);
  const over = L.write(FIN, cost('ALLOC-WSC-C03', 'NJ-C03', 150, 'SHARED-DISPLAY-WSC'));
  const after = L.allocationView('SHARED-DISPLAY-WSC');
  check('V2 超分摊在写入时退回写入方；原费用与已有份额不变', { result: 'REJECTED', reason: '超分摊：SHARED-DISPLAY-WSC 原费用 300，其他份额 210，本份额 150；退回写入方，原费用与上一有效份额不变', claimed: 210, total: 300, c03: undefined },
    { result: over.result, reason: over.reason, claimed: after.claimedKnownSum, total: after.total, c03: after.shares.find(x => x.line === 'ALLOC-WSC-C03') });
  // 载入已有异常记录（旧账本里已存的超分摊行）：展示异常，不把超额算入各店
  const st = JSON.parse(JSON.stringify(L.state));
  st.events.push(Object.assign(JSON.parse(JSON.stringify(cost('ALLOC-WSC-C03', 'NJ-C03', 150, 'SHARED-DISPLAY-WSC'))), { receivedAt: '2026-12-06T22:59:00+09:00', submittedAt: '2026-12-06T22:59:00+09:00' }));
  const L2 = Core.createLedger({ load: () => st }, { roster: SB.ROSTER, grants, clock });
  const w = L2.allocationView('SHARED-DISPLAY-WSC', { basis: 'legacy' });
  check('V2 载入的旧超分摊异常：显示超分摊待核，各店不计任何份额', { state: '超分摊，待核', allocated: {}, claimed: 360 }, { state: w.state, allocated: w.allocated, claimed: w.claimedKnownSum });
}

// ── ②-3 多人分别记交付；销售只汇总一次 ──
{
  const L = fresh();
  // v1.3 候选起，消体负责人 SIM-EL-01 也分派在同一原任务（本场唯一 A）；本用例只核两位美顾
  check('V3 同一原任务两位美顾执行人（另有消体负责人）', ['SIM-BA-01', 'SIM-BA-02', 'SIM-EL-01'], L.assigneesOf(C.task));
  for (const p of ['SIM-BA-01', 'SIM-BA-02']) L.write({ person: p }, ev({ id: 'SIM-DLV-' + p, sourceSystem: 'SIM-ICA', sourceLine: 'DLV-' + p, eventType: 'delivery', actorRole: '美顾', actorPerson: p, payload: { taskRef: C.task, personRef: p, orderRef: 'SIM-TX-NJ-S4', verdict: 'submitted' } }));
  const vp = (p, verdict) => L.write(OPS, ev({ id: 'SIM-VERP-' + p, sourceSystem: 'SIM-OPSV', sourceLine: 'VERP-' + p, eventType: 'delivery', context: Object.assign({}, C, { community: null }), actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', payload: { taskRef: C.task, personRef: p, orderRef: 'SIM-TX-NJ-S4', verdict } }));
  vp('SIM-BA-01', 'verified'); vp('SIM-BA-02', 'returned');
  check('V3 两人分别核验：一人通过、一人退回', [['SIM-BA-01', 'verified'], ['SIM-BA-02', 'returned']], L.deliveryView(C.task).filter(d => d.person.indexOf('SIM-BA-') === 0).map(d => [d.person, d.verdict]));
  const p = L.projectPOS();
  check('V3 两人都关联 S4，销售仍只汇总一次', { s4: 700, city: 1800 }, { s4: p.lines.filter(l => l.key === 'SIM-TX-NJ-S4').reduce((a, l) => a + l.amount, 0), city: p.city });
  check('V3 人员交付核验不算订单核对', undefined, L.verifiedLines()['SIM-TX-NJ-S4']);
}

// ── ②-4 目标按查看时点取有效版本 ──
{
  const L = fresh();
  const at = (t) => { const v = L.targetAsOf('SIM-TGT-WSC', t); return v.effective ? v.effective.id : null; };
  check('V4 11-30 查看：尚无生效目标（待补目标）', null, at('2026-11-30T12:00:00+08:00'));
  check('V4 12-06 查看：v1 生效，v2 已批待生效', { eff: 'SIM-TGT-WSC-v1', pending: ['SIM-TGT-WSC-v2'] }, { eff: at('2026-12-06T22:00:00+09:00'), pending: L.targetAsOf('SIM-TGT-WSC', '2026-12-06T22:00:00+09:00').pending.map(e => e.id) });
  check('V4 12-11 查看：v2 生效', 'SIM-TGT-WSC-v2', at('2026-12-11T09:00:00+08:00'));
  check('V4 回放 12-05：仍是 v1', 'SIM-TGT-WSC-v1', at('2026-12-05T09:00:00+08:00'));
  const t2 = L.current('SIM-TARGET', 'TGT-WSC', 'target'), v3 = Core.clone(t2);
  v3.version = 3; v3.previousRef = t2.id; v3.id = 'SIM-TGT-WSC-v3'; v3.payload.oldVersion = t2.id; v3.payload.effectiveAt = '2026-12-08T00:00:00+08:00'; v3.payload.approvalRef = null; v3.submittedAt = null; v3.receivedAt = null;
  L.write({ person: 'SIM-TGT-01' }, v3);
  check('V4 未批准的 v3 即使到期也不生效', 'SIM-TGT-WSC-v1', at('2026-12-09T09:00:00+08:00'));
  check('V4 目标批准不触发现金授权', { authorization: null, released: 0 }, { authorization: L.moneyTrail(C).authorization, released: L.moneyTrail(C).released });
  check('V4 城市经理页按查看时点取目标', 'SIM-TGT-WSC-v1', L.cityView(ctxAt).target.id);
}

// ── ②-5 跨档退款：实际退款期冲减并指回原成交行 ──
{
  const L = fresh();
  const rf = SB.posEvents(Core, 'SIM-OPS-01')[5];
  rf.id = 'SIM-E8'; rf.sourceSystem = 'SIM-RET'; rf.sourceLine = 'SRC-8'; rf.context.period = 'SIM-D3-D4'; rf.context.channel = 'O2O';
  Object.assign(rf.payload, { orderLine: 'NJ-R2', originalLine: 'SIM-TX-NJ-S4', amount: 50, effectiveDay: '2026-12-03', saleChannel: 'O2O', tradeLineKey: 'SIM-TX-NJ-R2' });
  check('V5 跨档退款入账', 'STORED', L.write(OPS, rf).result);
  const p = L.projectPOS(), line = p.lines.find(l => l.key === 'SIM-TX-NJ-R2');
  check('V5 原档 D1-D2 仍1800，退款记在实际退款期 D3-D4 的 12-03', { d12: 1800, d34: -50, day: { '2026-12-03': -50 }, d1: 900, d2: 900 }, { d12: p.periods['SIM-D1-D2'].city, d34: p.periods['SIM-D3-D4'].city, day: p.periods['SIM-D3-D4'].days, d1: p.days['2026-12-01'], d2: p.days['2026-12-02'] });
  check('V5 退款指回原成交行，归属沿用原行', { original: 'SIM-TX-NJ-S4', originalPeriod: 'SIM-D1-D2', originalDay: '2026-12-02', area: 'matched', community: 'NJ-C01' }, { original: line.original, originalPeriod: line.originalPeriod, originalDay: line.originalDay, area: line.area, community: line.community });
  check('V5 城市经理本档视图不被下一档退款改动', 1800, L.cityView(ctxAt).pos.city);
  const over = Core.clone(rf); over.id = 'SIM-E9'; over.sourceLine = 'SRC-9'; over.payload.tradeLineKey = 'SIM-TX-NJ-R3'; over.payload.amount = 680; L.write(OPS, over);
  check('V5 累计退款超原净额转待核，不冲减', { d34: -50, conflict: { key: 'SIM-TX-NJ-S4', old: 700, incoming: 680, state: '待核' } }, { d34: L.projectPOS().periods['SIM-D3-D4'].city, conflict: L.projectPOS().conflicts[0] });
}

// ── 本文件产生的事件全部按 Schema v1.1 校验 ──
{
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const L = fresh(); verifyAll(L); finance(L);
  L.draftDecision(CM, { line: 'DEC-S', ctx: ctxAt, action: 'wait', reason: '', basisRefs: BASIS, authorityRef: 'SIM-AUTH', requestedAmount: 0 }); L.sign(CM, 'DEC-S', '2026-12-06', 1);
  const v = spawnSync('python3', ['-I', '-c', 'import sys,json\nfrom jsonschema import Draft202012Validator,FormatChecker\ns,ev=json.load(sys.stdin)\nv=Draft202012Validator(s,format_checker=FormatChecker())\nprint(json.dumps([e["id"] for e in ev if not v.is_valid(e)]))'], { input: JSON.stringify([schema, L.state.events]), encoding: 'utf8' });
  if (v.status !== 0) throw Error(v.stderr);
  check('S 决定快照与新事件通过 Schema v1.1（' + L.state.events.length + ' 条）', [], JSON.parse(v.stdout));
}
console.log(JSON.stringify({ classification: 'ASSUMPTION', suite: 'v1.1 同分支补验（核心）', passed: results.length, results }, null, 1));
