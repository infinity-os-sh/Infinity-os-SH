// 小区投资模块 · 核心验收测试（Node，无依赖；Schema 校验需 python3 + jsonschema）
// 用法：node ou-community/tests/ou-core.test.cjs <Schema v1.1 路径>
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const Core = require('../ou-core.js');
const SB = require('../ou-sandbox-data.js');

const schemaPath = process.argv[2];
const results = [];
function check(name, expected, actual) { assert.deepEqual(actual, expected, name); results.push({ name, expected, actual }); }

let fixture = 'normal';
const grants = () => [Object.assign({}, SB.GRANT_BASE, SB.FIXTURES[fixture].grant)];
let tick = 0;
const clock = () => '2026-12-06T21:' + String(Math.floor(tick / 60) % 60).padStart(2, '0') + ':' + String(tick++ % 60).padStart(2, '0') + '+09:00';
const L = Core.createLedger(null, { roster: SB.ROSTER, grants, clock });
SB.seed(Core, L);
const C = SB.CTX;
const BA = { person: 'SIM-BA-01' }, CH = { person: 'SIM-CH-01' }, OPS = { person: 'SIM-OPS-01' }, FIN = { person: 'SIM-FIN-01' }, CM = { person: 'SIM-M' };
const ev = (o) => Core.makeEvent(Object.assign({ context: Object.assign({}, C) }, o));

// ── ① 体验可独立保存，追到原任务；只有体验时销售行为零 ──
const exp = ev({ id: 'SIM-EXP-1', sourceSystem: 'SIM-ICA', sourceLine: 'EXP-1', eventType: 'experience', actorRole: '美顾', actorPerson: 'SIM-BA-01', observedAt: '2026-12-01T10:30:00+08:00', payload: { taskRef: C.task, activityRef: 'SIM-ACT-1', consentFollowupRef: 'SIM-CONSENT-1' } });
check('E1 美顾保存体验', 'STORED', L.write(BA, exp).result);
check('E2 体验可追到原任务', { task: C.task, target: C.target, assignee: 'SIM-BA-01' }, (() => { const e = L.latest(x => x.eventType === 'experience')[0]; const t = L.taskOf(e.payload.taskRef); return { task: e.context.task, target: e.context.target, assignee: t.payload.assignee }; })());
check('E3 只有体验时销售行数为零', { lines: 0, city: 0 }, (() => { const p = L.projectPOS(); return { lines: p.lines.length, city: p.city }; })());
check('E4 体验在事件任务账', 1, L.fourBooks(C.task, C.target)['事件任务账'].filter(e => e.eventType === 'experience').length);
check('E5 别人的任务不能由他人登记', '非本人任务', (() => { const r = Core.createLedger(null, { roster: SB.ROSTER.concat([{ person: 'SIM-BA-09', role: '美顾', city: 'SIM-NJ', scope: 'NJ-C01' }]), grants, clock }); SB.seed(Core, r); const e2 = Core.clone(exp); e2.actorPerson = 'SIM-BA-09'; return r.write({ person: 'SIM-BA-09' }, e2).reason; })());

// ── 渠道负责人落实购买触点（线上、线下分开） ──
for (const [line, ch, node] of [['CH-OFF', '线下', 'SIM-WSC'], ['CH-O2O', 'O2O', 'SIM-WSC']]) {
  check('CH ' + ch, 'STORED', L.write(CH, ev({ id: 'SIM-' + line, sourceSystem: 'SIM-ICA', sourceLine: line, eventType: 'channel', context: Object.assign({}, C, { channel: ch, node }), actorRole: '渠道负责人', actorPerson: 'SIM-CH-01', observedAt: '2026-11-30T15:00:00+08:00', payload: { nodeRef: node + '/' + ch, agreementRef: 'SIM-AGR-' + line, priceLadderRef: 'SIM-PRICE-NJ-01', resourceProofRef: null } })).result);
}
check('CH 渠道负责人不能代录消费者购买', false, L.write(CH, SB.posEvents(Core, 'SIM-CH-01')[0]).ok);

// ── ② 700＋700 只计 700；整批重送不增；同键异额待核 ──
const rows = SB.posEvents(Core, 'SIM-OPS-01');
rows.forEach(r => L.write(OPS, r));
let p = L.projectPOS();
check('P2 线上成交700＋门店履约700只计700', 700, p.lines.filter(l => l.key === 'SIM-TX-NJ-S4').reduce((a, l) => a + l.amount, 0));
const before = p.city;
const resend = rows.map(r => L.write(OPS, r).result);
check('P3 整批重送全部判重复', rows.map(() => 'DUPLICATE'), resend);
check('P3 整批重送后金额不增', before, L.projectPOS().city);
const alt = Core.clone(rows[4]); alt.sourceLine = 'SIM-another'; alt.id = 'SIM-E5b'; alt.payload.amount = 710;
check('P4 同交易键另一来源报710：保留700', 'STORED', L.write(OPS, alt).result);
p = L.projectPOS();
check('P4 合计仍1800，冲突待核', { city: 1800, conflict: { key: 'SIM-TX-NJ-S4', old: 700, incoming: 710, state: '待核' } }, { city: p.city, conflict: p.conflicts[0] });
const same = Core.clone(rows[0]); same.payload.amount = 610;
const sr = L.write(OPS, same);
check('P5 同来源行改报610：网关转待核，不入账', { result: 'CONFLICT', old: 600, incoming: 610, city: 1800 }, { result: sr.result, old: sr.conflict.old, incoming: sr.conflict.incoming, city: L.projectPOS().city });

// ── ③ 两日各900，城市1800；目标1200、其他200、待归属400 ──
p = L.projectPOS();
check('P1 日、小区、城市可对账', { days: { '2026-12-01': 900, '2026-12-02': 900 }, areas: { matched: 1200, other: 200, pending: 400 }, city: 1800 }, { days: p.days, areas: p.areas, city: p.city });
check('P1 归属合计＝城市合计', p.city, p.areas.matched + p.areas.other + p.areas.pending);

// 运营逐行核对（写交付核验与证据引用）
const saleKeys = p.lines.filter(l => l.kind === 'sale').map(l => l.key);
saleKeys.forEach((k, i) => L.write(OPS, ev({ id: 'SIM-VER-' + i, sourceSystem: 'SIM-OPSV', sourceLine: 'VER-' + k, eventType: 'delivery', context: Object.assign({}, C, { community: null }), actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', observedAt: '2026-12-03T10:00:00+08:00', evidence: [{ evidenceId: 'SIM-EVID-POS', sourceSystem: 'SIM-POS', reference: k, objectId: k, window: 'SIM-D1-D2', asOf: '2026-12-03T10:00:00+08:00', ownerRole: '区域销售运营', access: 'read', version: '1', verifier: 'SIM-OPS-01' }], payload: { taskRef: C.task, personRef: 'SIM-OPS-01', orderRef: k, verdict: 'verified' } })));
check('OPS 五笔成交全部核对', 0, L.cityView(C).unverified.length);

// ── ④ 财务：投入180、漏损100、基准600/700 → +20/−20，保本650，暂缓追加 ──
const finEv = (sourceLine, type, payload, ver, prev) => ev({ id: 'SIM-' + sourceLine + '-v' + (ver || 1), version: ver || 1, previousRef: prev || null, sourceSystem: 'SIM-FIN', sourceLine, eventType: type, actorRole: '财务', actorPerson: 'SIM-FIN-01', observedAt: '2026-12-04T10:00:00+08:00', evidence: [{ evidenceId: type === 'cost' ? 'SIM-EVID-COST' : 'SIM-EVID-BASE', sourceSystem: 'SIM-FIN', reference: sourceLine, objectId: sourceLine, window: 'SIM-D1-D2', asOf: '2026-12-04T10:00:00+08:00', ownerRole: '财务', access: 'read', version: String(ver || 1), verifier: 'SIM-FIN-01' }], payload });
[['COST-BRAND', 'brand', 80], ['COST-TRADE', 'trade', 60], ['COST-SHOPPER', 'shopper', 40]].forEach(([l, c, a]) => L.write(FIN, finEv(l, 'cost', { costLine: l, category: c, amount: a, allocationRef: null })));
[['BASE-W1', 600], ['BASE-W2', 700]].forEach(([l, v]) => L.write(FIN, finEv(l, 'baseline', { windowRef: l, netSales: v, comparison: 'eligible', financeBridgeRef: 'SIM-BRIDGE-0.8x0.5', leakage: 100 })));
let a = L.cityView(C).assessment;
check('F1 净贡献+20/−20，保本650，暂缓追加', { gain: [20, -20], line: 650, notice: '暂缓追加｜跨线或保本', auto: false }, { gain: a.gain, line: a.line, notice: a.notice, auto: a.autoAuthorization });

function revise(line, type, mut) { const cur = L.current('SIM-FIN', line, type); const n = Core.clone(cur); n.version = cur.version + 1; n.previousRef = cur.id; n.id = 'SIM-' + line + '-v' + n.version; n.submittedAt = null; n.receivedAt = null; mut(n.payload); return L.write(FIN, n); }
revise('COST-TRADE', 'cost', pl => { pl.amount = null; });
a = L.cityView(C).assessment;
check('F2 撤投入：指出缺件与岗位', { notice: '暂缓追加｜本档投入核销原件｜财务核验岗', items: [{ what: '本档投入核销原件', role: '财务核验岗' }], gain: [null, null] }, { notice: a.notice, items: a.missingItems, gain: a.gain });
revise('COST-TRADE', 'cost', pl => { pl.amount = 60; });
revise('BASE-W1', 'baseline', pl => { pl.leakage = null; }); revise('BASE-W2', 'baseline', pl => { pl.leakage = null; });
a = L.cityView(C).assessment;
check('F3 撤漏损：指出缺件与岗位', { notice: '暂缓追加｜渠道迁移及漏损核对原件｜财务核验岗', role: '财务核验岗' }, { notice: a.notice, role: a.missingItems[0].role });
revise('BASE-W1', 'baseline', pl => { pl.leakage = 100; }); revise('BASE-W2', 'baseline', pl => { pl.leakage = 100; });
revise('BASE-W2', 'baseline', pl => { pl.netSales = null; pl.comparison = 'unknown'; });
a = L.cityView(C).assessment;
check('F4 撤可比基准：指出缺件与岗位', { notice: '暂缓追加｜可比无活动窗口 POS 原件（原件缺失）｜区域销售运营', gain: [20, null], double: '待核' }, { notice: a.notice, gain: a.gain, double: a.double });
revise('BASE-W2', 'baseline', pl => { pl.netSales = 700; pl.comparison = 'eligible'; });
a = L.cityView(C).assessment;
check('F1 恢复后回到+20/−20', [20, -20], a.gain);
check('F 修订保留历史版本（W2 共 5 版）', 5, L.state.events.filter(e => e.sourceLine === 'BASE-W2').length);
const stale = finEv('BASE-W2', 'baseline', { windowRef: 'BASE-W2', netSales: 650, comparison: 'eligible', financeBridgeRef: null, leakage: 100 }, 2, 'SIM-BASE-W2-v1');
check('F 并发：按旧版本修订被拒', false, L.write(FIN, stale).ok);

// ── ⑤ 越权、过期、超限、缺依据都不能形成有效批准；不触发放款 ──
const draft = (line, o) => ev({ id: 'SIM-DEC-' + line + '-v1', sourceSystem: 'SIM-ICA', sourceLine: 'DEC-' + line, eventType: 'decision', actorRole: '城市经理', actorPerson: 'SIM-M', observedAt: '2026-12-06T21:00:00+09:00', payload: Object.assign({ action: 'repeat', basisRefs: ['SIM-EVID-POS', 'SIM-EVID-COST', 'SIM-EVID-BASE'], reason: '跨保本线，补齐可比基准前同规模再试一档', nextReview: '2026-12-20T10:00:00+08:00', authorityRef: 'SIM-AUTH', state: 'submitted', requestedAmount: 180 }, o || {}) });
check('A1 美顾不能写经营决定', false, L.write(BA, Object.assign(draft('BA'), { actorRole: '美顾', actorPerson: 'SIM-BA-01' })).ok);
L.write(CM, draft('1'));
check('A1 美顾不能签认', '登录岗位无签认权', L.sign(BA, 'DEC-1', '2026-12-06').reason);
fixture = 'expired';
check('A2a 授权过期', '授权无效或过期', L.sign(CM, 'DEC-1', '2026-12-06').reason);
fixture = 'cap100';
check('A2b 超过限额', '超过授权限额', L.sign(CM, 'DEC-1', '2026-12-06').reason);
fixture = 'normal';
L.write(CM, draft('2', { authorityRef: null }));
check('A3a 缺授权引用', '缺授权引用', L.sign(CM, 'DEC-2', '2026-12-06').reason);
L.write(CM, draft('3', { basisRefs: [] }));
check('A3b 缺签认依据', '缺签认依据', L.sign(CM, 'DEC-3', '2026-12-06').reason);
L.write(CM, draft('4', { basisRefs: ['SIM-EVID-NOT-VERIFIED'] }));
check('A3c 依据未核实', '依据未核实', L.sign(CM, 'DEC-4', '2026-12-06').reason);
const ok = L.sign(CM, 'DEC-1', '2026-12-06', 1);
check('A-正向 模拟经营签认，不放款', { ok: true, approved: true, released: false }, { ok: ok.ok, approved: ok.approved, released: ok.released });
check('A-并发 同一决定第二份签认被拒', '并发：只接受一份有效签认', L.sign(CM, 'DEC-1', '2026-12-06', 1).reason);
const trail = L.moneyTrail(C);
check('A-三分 决定/授权/支付分别记录', { approved: 1, authorization: null, payment: null, released: 0 }, { approved: trail.decision.filter(d => d.payload.state === 'approved').length, authorization: trail.authorization, payment: trail.payment, released: trail.released });
const receipt = ev({ id: 'SIM-RC-1', sourceSystem: 'SIM-BUDGET', sourceLine: 'RC-DEC-1', eventType: 'budgetReceipt', actorRole: '预算端', actorPerson: 'SIM-BUDGET-SVC', observedAt: '2026-12-06T21:30:00+09:00', payload: { machineRef: 'SIM-MACHINE', authorizationRef: 'SIM-REL', paymentRef: null, released: 180 } });
check('A4 业务端冒充预算端', '拒绝：非预算来源', L.write({ person: 'SIM-BUDGET-SVC', channel: 'ICA' }, receipt).reason);
check('A4 城市经理不能写预算回执', false, L.write(CM, Object.assign(Core.clone(receipt), { actorRole: '城市经理', actorPerson: 'SIM-M' })).ok);
const r1 = L.write({ person: 'SIM-BUDGET-SVC', channel: 'SIM-BUDGET' }, receipt), r2 = L.write({ person: 'SIM-BUDGET-SVC', channel: 'SIM-BUDGET' }, receipt);
check('A-预算重试只入账一次', { first: 'STORED', retry: 'DUPLICATE', released: 180 }, { first: r1.result, retry: r2.result, released: L.moneyTrail(C).released });
check('A-支付仍单独为空', null, L.moneyTrail(C).payment);
check('A5 旧行缺引用可读、待补', { id: 'LEGACY-DEC-2026-10', missing: ['task', 'target'], state: '待补：task、target' }, L.legacyView(SB.LEGACY[0]));
check('A0 四账同一原任务双键可追', { 目标账: true, 事件任务账: true, 证据验收账: true, 价值预算激励账: true }, Object.fromEntries(Object.entries(L.fourBooks(C.task, C.target)).map(([k, v]) => [k, v.length > 0])));

// ── 所有落账事件按 Schema v1.1 校验 ──
if (schemaPath) {
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const events = L.state.events.concat(SB.LEGACY);
  const v = spawnSync('python3', ['-I', '-c', 'import sys,json\nfrom jsonschema import Draft202012Validator,FormatChecker\ns,ev=json.load(sys.stdin);Draft202012Validator.check_schema(s)\nv=Draft202012Validator(s,format_checker=FormatChecker())\nprint(json.dumps([[e["id"],[x.message for x in v.iter_errors(e)][:2]] for e in ev]))'], { input: JSON.stringify([schema, events]), encoding: 'utf8' });
  if (v.status !== 0) throw Error(v.stderr);
  const bad = JSON.parse(v.stdout).filter(x => x[1].length);
  check('S 全部落账事件（' + events.length + ' 条）通过 Schema v1.1', [], bad);
}
console.log(JSON.stringify({ classification: 'ASSUMPTION', passed: results.length, results: results.map(r => r.name) }, null, 1));
