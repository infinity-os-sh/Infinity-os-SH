// ICA 吴所村 v0.2 · 本档投入读取视图（活动／周边店／区域同一组数）
// 依据：签发任务书 §4 验收表（180／188 两组）与第 1、2、3、4 条；金额 ASSUMPTION，单位元。
// 样品凭证走第 3 版原 material.js（MaterialTrial.apply），不在测试里另算。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const V14 = path.join(__dirname, '..', 'contract', 'v1.4-candidate', '02_Schema_v1.4-candidate.json');
const Core = require('../ou-core.js');
const SB = require('../ou-sandbox-data.js');
globalThis.OUCore = Core;
require('../material.js');
const MT = globalThis.MaterialTrial;
const results = [], io = [];
function check(name, expected, actual) { assert.deepEqual(actual, expected, name); results.push(name); io.push({ case: name, output: actual }); }
const at = '2026-12-02T12:00:00+08:00', C = SB.CTX, A = SB.ACTIVITY, FIN = { person: 'SIM-FIN-01' }, EL = { person: 'SIM-EL-01' };

function book(treatment) {
  const L = Core.createLedger(null, { roster: SB.ROSTER, clock: () => at });
  SB.seed(Core, L);
  L.write(EL, Core.makeEvent({ id: A.ref + '-v1', sourceSystem: 'SIM-ICA', sourceLine: 'ACT-WSC-01', eventType: 'activity', context: Object.assign({}, C), actorRole: '消体负责人', actorPerson: 'SIM-EL-01', observedAt: at,
    payload: { activityRef: A.ref, ownerPersonRef: 'SIM-EL-01', theme: A.theme, brandRef: A.brandRef, sellingPoint: A.sellingPoint, placeRef: A.placeRef, scheduledAt: A.scheduledAt, sandboxSaleApprovalRef: null } }));
  function cost(line, amount, category, extra, ev, ctxOver) {
    const old = L.current('SIM-FIN', line, 'cost'), version = old ? old.version + 1 : 1, node = (ctxOver && ctxOver.node) || C.node;
    return L.write(FIN, Core.makeEvent({ sourceSystem: 'SIM-FIN', sourceLine: line, eventType: 'cost', id: line + '-v' + version, previousRef: old ? old.id : null, version, observedAt: at,
      context: Object.assign({}, C, ctxOver || {}), actorPerson: 'SIM-FIN-01', actorRole: '财务', payload: Object.assign({ costLine: line, amount, category, allocationRef: null }, extra || {}),
      evidence: ev === undefined ? [{ evidenceId: 'SIM-EV-' + line, sourceSystem: 'SIM-费用原件', reference: line, objectId: node, window: C.period, asOf: at, ownerRole: '财务', access: 'read', version: '1', verifier: 'SIM-FIN-01' }] : ev }));
  }
  [['brand', 80], ['trade', 60], ['shopper', 40]].forEach(([c, a]) => cost('COST-' + c.toUpperCase(), a, c));
  // 原 Trade 60 中有可追到吴所村社区店的陈列费 20（店别凭证：对象＝该店、期间＝本档）
  cost('ALLOC-WSC-DISPLAY', 20, 'trade', { allocationRef: 'COST-TRADE', purpose: '陈列', payerRef: '公司' }, undefined, { node: 'SIM-WSC', channel: '线下' });
  // 本场样品 8 元：第 3 版物料凭证（已含／另计）
  const base = { context: C, activity: A.ref, item: 'SIM-试吃小瓶', unit: '瓶' };
  const doc = Object.assign({}, base, { plan: Object.assign({}, base, { line: 'SIM-L5-M01', qty: 3 }), stock: Object.assign({}, base, { line: 'SIM-领退存明细-01', issue: 3, returned: 0, balance: 1, loss: 0 }),
    proof: Object.assign({}, base, { treatment, parent: treatment === 'included' ? 'COST-SHOPPER' : null, line: treatment === 'included' ? 'SIM-费用原件-内含#1' : 'SIM-费用原件-另计#1',
      stockLine: 'SIM-领退存明细-01', quantity: 2, amountFen: 800, unitFen: 400, asOf: '2026-12-07T13:00:00+09:00', payer: '公司', verified: true, verifier: 'SIM-FIN-01' }) });
  const mat = MT.apply(L, C, doc, 'SIM-FIN-01');
  return { L, cost, doc, mat };
}
const pick = (g) => Object.keys(g).reduce((o, k) => { if (g[k].length) o[k] = g[k].map(x => ({ amount: x.amount, source: x.category, state: x.state, basis: x.basis })); return o; }, {});
const area = (v) => ({ total: v.total, bySource: v.bySource, assigned: v.assigned, pending: v.pending });

// ── 第 1 组：样品已含在原 Shopper 40；门店陈列 20 来自原 Trade 60 ──
{
  const { L, doc, mat } = book('included'), v = L.investmentView(C);
  check('G1 物料凭证按「已含」入账', 'STORED', mat);
  check('G1 点吴所村活动：体验样品 8，Shopper／动销，指回原凭证（已含在 COST-SHOPPER）', { 动销: [{ amount: 8, source: 'shopper', state: '已归属', basis: ['SIM-MAT-SIM-费用原件-内含#1'] }] }, pick(v.forTarget('activity', A.ref).groups));
  check('G1 活动样品的费用处理', '已含在原 COST-SHOPPER', v.forTarget('activity', A.ref).items[0].treatment);
  check('G1 点社区店（线下）：陈列 20，Trade／陈列，显示凭证与归属依据', { 陈列: [{ amount: 20, source: 'trade', state: '已归属', basis: ['SIM-EV-ALLOC-WSC-DISPLAY'] }] }, pick(v.forTarget('node', 'SIM-WSC', '线下').groups));
  check('G1 回到区域：Brand 80＋Trade 60＋Shopper 40＝180；已归属 28、待归属 152', { total: 180, bySource: { brand: 80, trade: 60, shopper: 40 }, assigned: 28, pending: 152 }, area(v));
  check('G1 重复登记同一物料凭证 → DUPLICATE，金额不变', { mat: 'DUPLICATE', area: { total: 180, bySource: { brand: 80, trade: 60, shopper: 40 }, assigned: 28, pending: 152 } }, { mat: MT.apply(L, C, doc, 'SIM-FIN-01'), area: area(L.investmentView(C)) });
}
// ── 第 2 组：样品改为另行发生 8；同一笔门店陈列仍为 20 ──
{
  const { L, mat } = book('extra'), v = L.investmentView(C);
  check('G2 物料凭证按「另计」入账', 'STORED', mat);
  check('G2 活动：体验样品 8，独立费用原件', { amount: 8, treatment: '另行发生（独立费用原件）', parentLine: 'SIM-MAT-SIM-费用原件-另计#1' }, (x => ({ amount: x.amount, treatment: x.treatment, parentLine: x.parentLine }))(v.forTarget('activity', A.ref).items[0]));
  check('G2 区域：来源合计 188（Shopper 48）；已归属 28、待归属 160', { total: 188, bySource: { brand: 80, trade: 60, shopper: 48 }, assigned: 28, pending: 160 }, area(v));
  check('G2 社区店仍为陈列 20', 20, v.forTarget('node', 'SIM-WSC', '线下').counted);
}
// ── 第 2 条：撤掉 20 元的店别证明，保留 Trade 原件 ──
{
  const { L, cost } = book('included');
  cost('ALLOC-WSC-DISPLAY', 20, 'trade', { allocationRef: 'COST-TRADE', purpose: '陈列', payerRef: '公司', revisionReason: '店别证明撤回（测试）' }, [], { node: 'SIM-WSC', channel: '线下' });
  const v = L.investmentView(C), s = v.forTarget('node', 'SIM-WSC', '线下');
  check('撤店别证明：区域仍 180；门店显示待核；已归属 8；待归属 172', { area: { total: 180, bySource: { brand: 80, trade: 60, shopper: 40 }, assigned: 8, pending: 172 }, store: { counted: 0, state: '归属依据已撤，待核', previousBasis: ['SIM-EV-ALLOC-WSC-DISPLAY'], reason: '店别证明撤回（测试）' } },
    { area: area(v), store: { counted: s.counted, state: s.items[0].state, previousBasis: s.items[0].previousBasis, reason: s.items[0].revisionReason } });
  cost('COST-TRADE', null, 'trade');
  const v2 = L.investmentView(C);
  check('撤金额原件（Trade 改未知）→ 金额待核：不报完整总额，给已知小计', { total: null, known: 120, unknown: ['COST-TRADE'] }, { total: v2.total, known: v2.knownSubtotal, unknown: v2.sourceUnknown });
}
// ── 第 3 条：同图另一家店、O2O、下一档、默认门店都不能带出这 20 元 ──
{
  const { L } = book('included'), v = L.investmentView(C);
  check('隔离：测试乙店 0；O2O 前置仓 0；同店 O2O 渠道 0；下一档 0；原三行不作为门店投入',
    { storeB: 0, o2oHub: 0, wscO2O: 0, nextPeriod: { total: null, items: 0 }, wscKinds: ['share'] },
    { storeB: v.forTarget('node', 'SIM-TEST-STORE-B', '线下').items.length, o2oHub: v.forTarget('node', 'SIM-O2O-HUB', 'O2O').items.length, wscO2O: v.forTarget('node', 'SIM-WSC', 'O2O').items.length,
      nextPeriod: (x => ({ total: x.total === 0 ? null : x.total, items: x.items.length }))(L.investmentView(Object.assign({}, C, { period: 'SIM-D3-D4' }))),
      wscKinds: v.forTarget('node', 'SIM-WSC', '线下').items.map(x => x.kind) });
}
// ── 第 4 条：同一笔 20 换成进货支持／门店促销 → 分类变、区域合计不变；零售商付款 → 排除并留原因 ──
for (const [purpose, group] of [['进货', '进货'], ['动销', '动销']]) {
  const { L, cost } = book('included');
  cost('ALLOC-WSC-DISPLAY', 20, 'trade', { allocationRef: 'COST-TRADE', purpose, payerRef: '公司', revisionReason: '用途更正为' + purpose }, undefined, { node: 'SIM-WSC', channel: '线下' });
  const v = L.investmentView(C);
  check('用途改为' + purpose + '：门店归入「' + group + '」，区域仍 180／28／152', { groups: [group], area: { total: 180, bySource: { brand: 80, trade: 60, shopper: 40 }, assigned: 28, pending: 152 } }, { groups: Object.keys(pick(v.forTarget('node', 'SIM-WSC', '线下').groups)), area: area(v) });
}
{
  const { L, cost } = book('included');
  cost('ALLOC-WSC-DISPLAY', 20, 'trade', { allocationRef: 'COST-TRADE', purpose: '陈列', payerRef: '零售商', revisionReason: '实为零售商自付' }, undefined, { node: 'SIM-WSC', channel: '线下' });
  const v = L.investmentView(C), s = v.forTarget('node', 'SIM-WSC', '线下');
  check('零售商付款：公司投入口径排除并保留原因；已归属回到 8', { counted: 0, state: '零售商付款，不计公司投入', reason: '实为零售商自付', assigned: 8 }, { counted: s.counted, state: s.items[0].state, reason: s.items[0].revisionReason, assigned: v.assigned });
}

// ── Schema：两组账本全部事件（含份额 purpose／payerRef、物料凭证）通过 v1.4 候选 ──
const ver = (p, evs) => { const r = spawnSync('python3', ['-I', '-c', 'import sys,json\nfrom jsonschema import Draft202012Validator,FormatChecker\ns,ev=json.load(sys.stdin)\nv=Draft202012Validator(s,format_checker=FormatChecker())\nprint(json.dumps([e["id"] for e in ev if not v.is_valid(e)]))'], { input: JSON.stringify([JSON.parse(fs.readFileSync(p, 'utf8')), evs]), encoding: 'utf8' }); if (r.status) throw Error(r.stderr); return JSON.parse(r.stdout); };
{
  const evs = [book('included').L, book('extra').L].reduce((a, L) => a.concat(L.state.events), []);
  check('S 两组账本全部 ' + evs.length + ' 条事件通过 v1.4 候选 Schema', [], ver(V14, evs));
}
if (process.argv[2] === '--io') fs.writeFileSync(process.argv[3], JSON.stringify({ classification: 'ASSUMPTION', unit: '元', cases: io }, null, 1));
console.log(JSON.stringify({ classification: 'ASSUMPTION', suite: '吴所村 v0.2 本档投入读取视图', passed: results.length, results }, null, 1));
