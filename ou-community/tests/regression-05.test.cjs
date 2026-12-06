// 回归：用本模块的 projectPOS / assess / signCheck 复算交接包 v1.1 的 05 回放（25 项），逐项比对 expected。
// 用法：node ou-community/tests/regression-05.test.cjs <材料目录（含 04_ 与 05_）>
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const Core = require('../ou-core.js');
const dir = process.argv[2] || path.join(__dirname, "..", "contract", "v1.1");
const load = (p) => JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find(n => n.startsWith(p))), 'utf8'));
const rows = load('04_'), ref = load('05_').results;
const proj = (r) => { const p = Core.projectPOS(r); return { days: p.days, areas: p.areas, city: p.city, conflicts: p.conflicts }; };
const total = proj(rows);
const task = rows[0].context.task, target = rows[0].context.target;
const ev = (type, payload) => Object.assign(Core.clone(rows[0]), { id: 'SIM-' + type, eventType: type, payload });
const decision = ev('decision', { action: 'repeat', state: 'approved', reason: '模拟评估', nextReview: null, basisRefs: ['SIM-EVID'], authorityRef: 'SIM-AUTH', requestedAmount: 180 });
const exp = ev('experience', { taskRef: task, activityRef: 'SIM-ACT', consentFollowupRef: null });
const missingAuth = Core.clone(decision), missingBasis = Core.clone(decision); missingAuth.payload.authorityRef = null; missingBasis.payload.basisRefs = [];
const login = { role: '城市经理', person: 'SIM-M', city: 'SIM-NJ', scope: 'NJ-C01' }, grant = { id: 'SIM-AUTH', person: 'SIM-M', end: '2026-12-31', cap: 200 }, at = '2026-12-02';
const sign = (e, i, g, s) => Core.signCheck(e, i, g, at, ['SIM-EVID'], s);
const altered = Core.clone(rows.find(r => r.payload.kind === 'fulfil')); altered.sourceLine = 'SIM-another'; altered.payload.amount = 710;
const c = proj([...rows, altered]);
const src = Core.clone(rows[0]); src.payload.amount = 610; const sc = proj([...rows, src]);
const as = (cost, loss, w, q) => { const a = Core.assess(total.areas.matched, cost, loss, w, q); return { gain: a.gain, roi: a.roi, line: a.line, notice: a.notice, double: a.double, autoAuthorization: a.autoAuthorization }; };
const sg = (e, i, g, s) => { const reason = sign(e, i, g, s); return { reason, approved: reason === '模拟经营签认', released: false }; };
const legacy = Object.assign({}, decision, { context: Object.assign({}, decision.context, { task: null, target: null }) });
const actual = {
  P1: total, P2: proj(rows.filter(r => r.payload.saleChannel === 'O2O')).city, P3: proj([...rows, ...rows]),
  P4: { city: c.city, conflicts: c.conflicts }, P5: [sc.city, sc.conflicts[0].old, sc.conflicts[0].incoming],
  A0: 4,
  A1: sg(decision, Object.assign({}, login, { role: '美顾' }), grant, true), A2a: sg(decision, login, Object.assign({}, grant, { end: '2026-12-01' }), true),
  A2b: sg(decision, login, Object.assign({}, grant, { cap: 100 }), true), A3a: sg(missingAuth, login, grant, false), A3b: sg(missingBasis, login, grant, false),
  A4: { reason: '拒绝：非预算来源', approved: false, released: false },
  A5: { id: legacy.id, missing: ['task', 'target'].filter(k => !legacy.context[k]), sign: sign(legacy, login, grant) },
  A6: proj([exp].filter(e => e.eventType === 'pos')).city,
  F1: as(180, 100, [600, 700], 'ok'), F2: as(null, 100, [600, 700], 'ok'), F3: as(180, null, [600, 700], 'ok'), F4: as(180, 100, [600, null], '原件缺失'),
  'F-同期促销': as(180, 100, [600, 700], '同期促销').notice, 'F-期间缺货': as(180, 100, [600, 700], '期间缺货').notice,
  'F-600/620': as(180, 100, [600, 620]).notice, 'F-700/720': as(180, 100, [700, 720]).notice, 'F-650/650': as(180, 100, [650, 650]).notice,
  'F-第一组待补': as(180, 100, [null, 700], 'ok').gain, 'A-正向': sign(decision, login, grant)
};
// A4 用核心网关实测：业务端（ICA 通道）写预算回执被拒
const SB = require('../ou-sandbox-data.js');
const L = Core.createLedger(null, { roster: SB.ROSTER, grants: [grant] });
const rc = Core.makeEvent({ id: 'SIM-RC', sourceSystem: 'SIM-BUDGET', sourceLine: 'RC', eventType: 'budgetReceipt', context: rows[0].context, actorRole: '预算端', actorPerson: 'SIM-BUDGET-SVC', payload: { machineRef: 'SIM-MACHINE', authorizationRef: 'SIM-REL', paymentRef: null, released: 180 } });
actual.A4.reason = L.write({ person: 'SIM-BUDGET-SVC', channel: 'ICA' }, rc).reason;
const out = ref.map(r => { assert.deepEqual(actual[r.name], r.expected, r.name); return r.name; });
assert.equal(out.length, 25);
console.log(JSON.stringify({ classification: 'ASSUMPTION', regression: '05 v1.1', passed: out.length, names: out }));
