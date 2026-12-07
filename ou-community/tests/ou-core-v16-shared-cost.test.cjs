// ICA 吴所村 v0.2 · 共享费用回归（签发任务书 §4 增补三例 + 逐店明细）
// 用法：node ou-community/tests/ou-core-v16-shared-cost.test.cjs [--io 输出文件]
// 金额 ASSUMPTION，单位元；SIM-TEST-STORE-B 仅供测试，无真实门店映射。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Core = require('../ou-core.js');
const SB = require('../ou-sandbox-data.js');
const results = [], io = [];
function check(name, expected, actual) { assert.deepEqual(actual, expected, name); results.push(name); io.push({ case: name, output: actual }); }
const at = '2026-12-02T12:00:00+08:00', FIN = { person: 'SIM-FIN-01' }, C = SB.CTX;

function book() {
  const L = Core.createLedger(null, { roster: SB.ROSTER, clock: () => at });
  function write(line, amount, category, parent, node, proof, extra) {
    const old = L.current('SIM-FIN', line, 'cost'), version = old ? old.version + 1 : 1;
    return L.write(FIN, Core.makeEvent({
      sourceSystem: 'SIM-FIN', sourceLine: line, eventType: 'cost', id: line + '-v' + version, previousRef: old ? old.id : null, version,
      observedAt: at, context: Object.assign({}, C, { node }), actorPerson: 'SIM-FIN-01', actorRole: '财务',
      payload: Object.assign({ costLine: line, amount, category, allocationRef: parent }, extra || {}),
      evidence: proof === false ? [] : [{ evidenceId: 'SIM-EV-' + line + (proof === 'v2' ? '-v2' : ''), sourceSystem: 'SIM-费用原件', reference: line, objectId: typeof proof === 'string' && proof.indexOf('OBJ:') === 0 ? proof.slice(4) : node,
        window: C.period, asOf: at, ownerRole: '财务', access: 'read', version: '1', verifier: 'SIM-FIN-01' }]
    }));
  }
  [['brand', 80], ['trade', 60], ['shopper', 40]].forEach(([c, a]) => write('COST-' + c.toUpperCase(), a, c, null, C.node));
  write('SIM-ALLOC-A', 20, 'trade', 'COST-TRADE', C.node);
  write('SIM-ALLOC-B', 15, 'trade', 'COST-TRADE', 'SIM-TEST-STORE-B');
  return { L, write };
}
const by = (L) => { const fi = L.financeInputs(C), v = L.allocationView('COST-TRADE');
  const src = {}; fi.costs.forEach(e => { src[e.payload.category] = (src[e.payload.category] || 0) + e.payload.amount; });
  return { fi, v, src, store: (ref) => v.shares.filter(s => s.node === ref).map(s => ({ line: s.line, amount: s.amount, state: s.label, basis: s.basis })) }; };

// ── 例 1 两店共享 ──
{
  const { L } = book(), r = by(L);
  check('例1 公司总投入 180（份额不再重复计数）', 180, r.fi.cost);
  check('例1 按来源 Brand 80／Trade 60／Shopper 40，合计回到 180', { brand: 80, trade: 60, shopper: 40 }, r.src);
  check('例1 Trade 60：甲 20、乙 15 已归属，该笔待分 25', { total: 60, byBeneficiary: { [C.node]: 20, 'SIM-TEST-STORE-B': 15 }, assigned: 35, pending: 25, complete: true, state: '平衡' },
    { total: r.v.total, byBeneficiary: r.v.byBeneficiary, assigned: r.v.allocatedSum, pending: r.v.unallocated, complete: r.v.attributionComplete, state: r.v.state });
  check('例1 甲店明细只见自己的 20', [{ line: 'SIM-ALLOC-A', amount: 20, state: '已归属', basis: ['SIM-EV-SIM-ALLOC-A'] }], r.store(C.node));
  check('例1 乙店明细只见自己的 15（不带出甲店 20）', [{ line: 'SIM-ALLOC-B', amount: 15, state: '已归属', basis: ['SIM-EV-SIM-ALLOC-B'] }], r.store('SIM-TEST-STORE-B'));
}
// ── 例 2 撤回甲店归属依据（原费用凭证与乙店依据有效）──
{
  const { L, write } = book();
  write('SIM-ALLOC-A', 20, 'trade', 'COST-TRADE', C.node, false, { correctionReason: '店别证明撤回（测试）' });
  const r = by(L), a = r.v.shares.find(s => s.line === 'SIM-ALLOC-A');
  check('例2 公司总额仍 180', 180, r.fi.cost);
  check('例2 甲 20 转待核，乙保留 15；Trade 已归属 15、待归属 45', { byBeneficiary: { 'SIM-TEST-STORE-B': 15 }, assigned: 15, pending: 45, complete: false, pendingLines: ['SIM-ALLOC-A'] },
    { byBeneficiary: r.v.byBeneficiary, assigned: r.v.allocatedSum, pending: r.v.unallocated, complete: r.v.attributionComplete, pendingLines: r.v.pending.map(s => s.line) });
  check('例2 旧证据与撤回原因可追溯', { state: '归属依据已撤，待核', previousBasis: ['SIM-EV-SIM-ALLOC-A'], reason: '店别证明撤回（测试）', versions: [{ version: 1, evidence: ['SIM-EV-SIM-ALLOC-A'] }, { version: 2, evidence: [] }] },
    { state: a.label, previousBasis: a.previousBasis, reason: a.correctionReason, versions: a.versions.map(x => ({ version: x.version, evidence: x.evidence })) });
}
// ── 例 3 甲店份额金额未知（原 Trade 60 仍有效）──
{
  const { L, write } = book();
  write('SIM-ALLOC-A', null, 'trade', 'COST-TRADE', C.node, false);
  const r = by(L);
  check('例3 公司总额仍 180（不因份额未知变成未知）', 180, r.fi.cost);
  check('例3 甲店金额待核；Trade 已归属 15、待归属 45；归属已核齐＝否', { aState: '金额待核', aAmount: null, assigned: 15, pending: 45, complete: false },
    { aState: r.v.shares.find(s => s.line === 'SIM-ALLOC-A').label, aAmount: r.v.shares.find(s => s.line === 'SIM-ALLOC-A').amount, assigned: r.v.allocatedSum, pending: r.v.unallocated, complete: r.v.attributionComplete });
}
// ── 补充反例 ──
{
  const { L, write } = book();
  const dup = L.write(FIN, Core.clone(L.current('SIM-FIN', 'SIM-ALLOC-B', 'cost')));
  check('R1 同一份额重复提交 → DUPLICATE，总额与归属不变', { result: 'DUPLICATE', area: 180, assigned: 35 }, { result: dup.result, area: L.financeInputs(C).cost, assigned: L.allocationView('COST-TRADE').allocatedSum });
  write('SIM-ALLOC-C', 10, 'trade', 'COST-TRADE', C.node, 'OBJ:SIM-OTHER-STORE');
  const c = L.allocationView('COST-TRADE').shares.find(s => s.line === 'SIM-ALLOC-C');
  check('R2 默认节点不自动成为受益门店：依据对象与门店不符 → 不归属', { state: '依据与门店／期间不符，待核', beneficiaryRef: null, assigned: 35 }, { state: c.label, beneficiaryRef: c.beneficiaryRef, assigned: L.allocationView('COST-TRADE').allocatedSum });
}
{
  const { L, write } = book();
  write('SIM-ALLOC-D', 40, 'trade', 'COST-TRADE', 'SIM-TEST-STORE-B');
  const v = L.allocationView('COST-TRADE');
  check('R3 已知份额合计 75 超过原 60 → 超分摊待核，总额仍 180', { state: '超分摊，待核', claimed: 75, area: 180 }, { state: v.state, claimed: v.claimedKnownSum, area: L.financeInputs(C).cost });
}
{
  const L = Core.createLedger(null, { roster: SB.ROSTER, clock: () => at });
  const nxt = Object.assign({}, C, { period: 'SIM-D3-D4' });
  const w = (line, community, amount, alloc) => L.write(FIN, Core.makeEvent({ id: 'SIM-' + line, sourceSystem: 'SIM-FIN', sourceLine: line, eventType: 'cost', context: Object.assign({}, nxt, { community }), actorRole: '财务', actorPerson: 'SIM-FIN-01', payload: { costLine: line, category: 'trade', amount, allocationRef: alloc } }));
  w('SHARED-DISPLAY-WSC', null, 300, null); w('ALLOC-WSC-C01', 'NJ-C01', 120, 'SHARED-DISPLAY-WSC'); w('ALLOC-WSC-C02', 'NJ-C02', 90, 'SHARED-DISPLAY-WSC');
  const v = L.allocationView('SHARED-DISPLAY-WSC');
  check('R4 旧沙箱跨档共享样例仍按原口径：本小区计 120，本档不受影响，归属已核齐＝否（旧行无依据）',
    { d34: 120, d12: null, allocated: { 'NJ-C01': 120, 'NJ-C02': 90 }, unallocated: 90, complete: false, legacy: ['旧沙箱分摊行（无归属依据）', '旧沙箱分摊行（无归属依据）'] },
    { d34: L.financeInputs(nxt).cost, d12: L.financeInputs(C).cost, allocated: v.allocated, unallocated: v.unallocated, complete: v.attributionComplete, legacy: v.shares.map(s => s.label) });
}
if (process.argv[2] === '--io') fs.writeFileSync(process.argv[3], JSON.stringify({ classification: 'ASSUMPTION', unit: '元', cases: io }, null, 1));
console.log(JSON.stringify({ classification: 'ASSUMPTION', suite: '吴所村 v0.2 共享费用回归', passed: results.length, results }, null, 1));
