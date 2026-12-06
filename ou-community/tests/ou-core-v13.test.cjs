// 城市经理建议一致性（核心层）：首屏、候选卡、决定表单与决定快照引用同一项投资建议
// 例①：重叠班次保留、独立人工凭证已核 → 停止原配置；班次纠正不改变费用
// 例②：仅改变证据条件（人工凭证待核／可比基准待核）→ 暂缓追加，列待核原件与岗位
// 两例：另选动作记本人理由；保存、重开后历史还原当时建议、依据、本人决定与理由；同笔净销与人工只计一次；已释放 0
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
const C = SB.CTX, ctxAt = Object.assign({}, C, { at: '2026-12-06T23:30:00+09:00' });
const OPS = { person: 'SIM-OPS-01' }, CH = { person: 'SIM-CH-01' }, FIN = { person: 'SIM-FIN-01' }, CM = { person: 'SIM-M' };
const ev = (o) => Core.makeEvent(Object.assign({ context: Object.assign({}, C) }, o));
const evid = (id, ref, who, role, ver) => [{ evidenceId: id, sourceSystem: 'SIM-' + role, reference: ref, objectId: ref, window: C.period, asOf: '2026-12-04T10:00:00+08:00', ownerRole: role, access: 'read', version: String(ver || 1), verifier: who }];
// 本机存储（模拟同一浏览器：保存后关闭、重开）
function memStore() { let blob = null; return { load: () => blob ? JSON.parse(blob) : null, save: (s) => { blob = JSON.stringify(s); } }; }
const open = (store) => { const L = Core.createLedger(store, { roster: SB.ROSTER, grants: () => [SB.GRANT_BASE], clock }); SB.seed(Core, L); return L; };

function build(store, o) {
  const L = open(store);
  SB.posEvents(Core, 'SIM-OPS-01').forEach(r => L.write(OPS, r));
  L.projectPOS().lines.filter(l => l.kind === 'sale').forEach((l, i) => L.write(OPS, ev({ id: 'SIM-VER-' + i, sourceSystem: 'SIM-OPSV', sourceLine: 'VER-' + l.key, eventType: 'delivery', context: Object.assign({}, C, { community: null }), actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', evidence: evid('SIM-EVID-POS', l.key, 'SIM-OPS-01', '区域销售运营'), payload: { taskRef: C.task, personRef: 'SIM-OPS-01', orderRef: l.key, verdict: 'verified' } })));
  const fin = (line, type, payload, ver, prev, verified) => L.write(FIN, ev({ id: 'SIM-' + line + '-v' + ver, version: ver, previousRef: prev, sourceSystem: 'SIM-FIN', sourceLine: line, eventType: type, actorRole: '财务', actorPerson: 'SIM-FIN-01', evidence: verified ? evid(type === 'cost' ? 'SIM-EVID-COST' : 'SIM-EVID-BASE', line, 'SIM-FIN-01', '财务', ver) : [], payload }));
  [['COST-BRAND', 'brand', 80], ['COST-TRADE', 'trade', 60], ['COST-SHOPPER', 'shopper', 40]].forEach(([l, c, a]) => fin(l, 'cost', { costLine: l, category: c, amount: a, allocationRef: null }, 1, null, true));
  fin('BASE-W1', 'baseline', { windowRef: 'BASE-W1', netSales: 600, comparison: 'eligible', financeBridgeRef: 'SIM-BRIDGE', leakage: 100 }, 1, null, true);
  fin('BASE-W2', 'baseline', o.w2Pending ? { windowRef: 'BASE-W2', netSales: null, comparison: 'unknown', financeBridgeRef: 'SIM-BRIDGE', leakage: 100 } : { windowRef: 'BASE-W2', netSales: 700, comparison: 'eligible', financeBridgeRef: 'SIM-BRIDGE', leakage: 100 }, 1, null, true);
  fin('LABOR-WSC', 'cost', { costLine: 'LABOR-WSC', category: 'shopper', amount: null, allocationRef: null, laborTreatment: 'included', includedIn: 'COST-SHOPPER（外包促销服务费）', revisionReason: null }, 1, null, true);
  fin('LABOR-WSC', 'cost', { costLine: 'LABOR-WSC', category: 'shopper', amount: 120, allocationRef: null, laborTreatment: 'separate', includedIn: null, revisionReason: '外包合同不含驻店人工，另有劳务费凭证' }, 2, 'SIM-LABOR-WSC-v1', false);
  if (o.laborVerified) fin('LABOR-WSC', 'cost', { costLine: 'LABOR-WSC', category: 'shopper', amount: 120, allocationRef: null, laborTreatment: 'separate', includedIn: null, revisionReason: '劳务费凭证已核' }, 3, 'SIM-LABOR-WSC-v2', true);
  // 门店链核实到上架
  const step = (line, st, at, extra) => { L.write(CH, ev({ id: 'SIM-' + line, sourceSystem: 'SIM-STORE', sourceLine: line, eventType: 'storeStep', actorRole: '渠道负责人', actorPerson: 'SIM-CH-01', observedAt: at, payload: Object.assign({ step: st, orderRef: 'SIM-PO-WSC-01', quantity: 24, unit: '瓶', location: null, sourceRef: 'SIM-V-' + line }, extra || {}) }));
    const cur = L.current('SIM-STORE', line, 'storeStep'), n = Core.clone(cur); n.version = 2; n.previousRef = cur.id; n.id = cur.id + '-v2'; n.actorRole = '区域销售运营'; n.actorPerson = 'SIM-OPS-01'; n.evidence = evid('SIM-EVID-STORE', line, 'SIM-OPS-01', '区域销售运营', 2); n.submittedAt = null; n.receivedAt = null; L.write(OPS, n); };
  step('PO-1', 'order', '2026-11-29T10:00:00+08:00'); step('ARR-1', 'arrival', '2026-11-30T15:00:00+08:00'); step('SHELF-1', 'shelf', '2026-12-01T11:00:00+08:00', { location: 'shelf', quantity: 12 });
  // 班次：两场＋一场，另有一条与 BA-01 12-02 时段重叠
  const shift = (ref, p, s, e) => L.write(OPS, ev({ id: 'SIM-' + ref, sourceSystem: 'SIM-SHIFT', sourceLine: ref, eventType: 'staffing', actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', payload: { personRef: p, shiftRef: ref, activityRef: null, start: s, end: e, deliveryRef: null, sourceRef: 'SIM-SHIFT-SHEET#' + ref } }));
  shift('SH-BA01-1201', 'SIM-BA-01', '2026-12-01T10:00:00+08:00', '2026-12-01T13:00:00+08:00');
  shift('SH-BA01-1202', 'SIM-BA-01', '2026-12-02T10:00:00+08:00', '2026-12-02T13:00:00+08:00');
  shift('SH-BA02-1202', 'SIM-BA-02', '2026-12-02T14:00:00+08:00', '2026-12-02T18:00:00+08:00');
  shift('SH-BA01-1202-DUP', 'SIM-BA-01', '2026-12-02T11:00:00+08:00', '2026-12-02T12:30:00+08:00');
  return L;
}
const once = (L) => ({ city: L.projectPOS().city, s4: L.projectPOS().lines.filter(l => l.key === 'SIM-TX-NJ-S4').reduce((a, l) => a + l.amount, 0), laborCounted: L.laborView(C).reduce((a, x) => a + x.counted, 0), released: L.moneyTrail(C).released });

// ── 例① ──
{
  const store = memStore(), L = build(store, { laborVerified: true });
  const v = L.investmentAdvice(ctxAt);
  const ov = v.items.find(x => x.what.indexOf('时段重叠') > 0);
  check('①-1 统一建议：停止原配置；净贡献 −100／−140；已投 300', { notice: '停止原配置', action: 'stop', gain: [-100, -140], cost: 300 }, { notice: v.notice, action: v.action, gain: v.gain, cost: v.basis.cost });
  check('①-2 重叠班次照列待核（区域销售运营），不改变建议', { role: '区域销售运营', material: false, effect: '不改变费用：人工按已核凭证计' }, { role: ov.role, material: ov.material, effect: ov.effect });
  check('①-3 候选卡与统一建议相同', { notice: v.notice, action: v.action }, (() => { const n = L.nextCandidate(ctxAt); return { notice: n.text, action: n.action }; })());
  // 城市经理另选「调整」，写本人理由
  check('①-4 另选动作不写理由被拦', '另选「调整」须写本人理由', L.draftDecision(CM, { line: 'DEC-A', ctx: ctxAt, action: 'adjust', reason: '', basisRefs: ['SIM-EVID-POS', 'SIM-EVID-COST', 'SIM-EVID-BASE'], authorityRef: 'SIM-AUTH', requestedAmount: 120 }).reason);
  const own = '停掉外包驻店，改由社区店主自陈列，下一档只保留 Brand 投入';
  const d = L.draftDecision(CM, { line: 'DEC-A', ctx: ctxAt, action: 'adjust', reason: own, basisRefs: ['SIM-EVID-POS', 'SIM-EVID-COST', 'SIM-EVID-BASE'], authorityRef: 'SIM-AUTH', requestedAmount: 120 });
  check('①-5 保存：另选「调整」', { ok: true, adopted: false }, { ok: d.ok, adopted: d.adopted });
  const s1 = L.sign(CM, 'DEC-A', '2026-12-06', 1);
  // 班次纠正：DUP 实为 12-01 下午另一班 → 人次、工时变，费用与建议不变
  const cur = L.current('SIM-SHIFT', 'SH-BA01-1202-DUP', 'staffing'), n = Core.clone(cur); n.version = 2; n.previousRef = cur.id; n.id = cur.id + '-v2'; n.submittedAt = null; n.receivedAt = null;
  Object.assign(n.payload, { start: '2026-12-01T14:00:00+08:00', end: '2026-12-01T15:30:00+08:00', sourceRef: 'SIM-SHIFT-SHEET#SH-BA01-1202-DUP（纠正：实为 12-01 下午）' });
  L.write(OPS, n);
  const sv = L.staffView(C.task), v2 = L.investmentAdvice(ctxAt);
  check('①-6 决定保存后再纠正班次：人次 3→4、工时 10→11.5，重叠清零；费用仍 300，建议仍停止原配置', { visits: 4, hours: 11.5, overlaps: 0, cost: 300, notice: '停止原配置' }, { visits: sv.visits, hours: sv.hours, overlaps: sv.overlaps.length, cost: v2.basis.cost, notice: v2.notice });
  // 重开（同一本机存储）
  const R = open(store), h = R.decisionHistory(C).find(x => x.line === 'DEC-A');
  check('①-7 重开后历史还原（含保存时的重叠班次待核）：当时建议、依据、本人决定与理由', {
    suggestion: '停止原配置', gain: [-100, -140], cost: 300, matched: 1200, labor: [['LABOR-WSC', '另行发生（已核）', 120]], overlapListed: true, action: 'adjust', adopted: false, reason: own, states: ['submitted', 'approved'] }, {
    suggestion: h.suggestion.notice, gain: h.suggestion.gain, cost: h.suggestion.basis.cost, matched: h.suggestion.basis.matched, labor: h.suggestion.labor.map(x => [x.line, x.state, x.counted]),
    overlapListed: h.suggestion.items.some(x => x.what.indexOf('时段重叠') > 0 && x.material === false), action: h.action, adopted: h.adopted, reason: h.reason, states: h.versions.map(x => x.state) });
  check('①-8 同笔净销与人工只计一次，已释放 0', { city: 1800, s4: 700, laborCounted: 120, released: 0, signReleased: false }, Object.assign(once(R), { signReleased: s1.released }));
}

// ── 例②：仅改变证据条件 ──
{
  const store = memStore(), L = build(store, { laborVerified: false });
  const v = L.investmentAdvice(ctxAt), li = v.items.find(x => x.what.indexOf('人工费用') === 0);
  check('②-1 人工凭证待核且改变保本判断 → 暂缓追加，列原件与岗位', { notice: '暂缓追加｜跨线或保本；人工费用 LABOR-WSC 是否计入（凭证待核）｜财务核验岗', action: 'wait', role: '财务核验岗', material: true, effect: '不计入时为「暂缓追加｜跨线或保本」，计入 ¥120 后为「停止原配置」' },
    { notice: v.notice, action: v.action, role: li.role, material: li.material, effect: li.effect });
  check('②-2 候选卡与统一建议相同', { notice: v.notice, action: v.action }, (() => { const n = L.nextCandidate(ctxAt); return { notice: n.text, action: n.action }; })());
  check('②-3 重叠班次仍列待核，但不改变建议（人工按凭证金额计）', { role: '区域销售运营', material: false, effect: '不改变费用：人工按凭证金额计（凭证待核另列）' }, (() => { const o = v.items.find(x => x.what.indexOf('时段重叠') > 0); return { role: o.role, material: o.material, effect: o.effect }; })());
  const own = 'O2O 复购已起，愿意再试一档，同时请财务三日内核劳务费凭证';
  const d = L.draftDecision(CM, { line: 'DEC-B', ctx: ctxAt, action: 'repeat', reason: own, basisRefs: ['SIM-EVID-POS', 'SIM-EVID-COST', 'SIM-EVID-BASE'], authorityRef: 'SIM-AUTH', requestedAmount: 180 });
  const s2 = L.sign(CM, 'DEC-B', '2026-12-06', 1);
  const R = open(store), h = R.decisionHistory(C).find(x => x.line === 'DEC-B');
  check('②-4 重开后历史还原：当时建议（暂缓追加＋待核原件）、依据、本人决定与理由', {
    ok: true, suggestionStartsWait: true, laborPendingInSnapshot: true, cost: 180, action: 'repeat', adopted: false, reason: own }, {
    ok: d.ok, suggestionStartsWait: h.suggestion.notice.indexOf('暂缓追加') === 0, laborPendingInSnapshot: h.suggestion.items.some(x => x.what.indexOf('人工费用 LABOR-WSC') === 0 && x.material && x.role === '财务核验岗'), cost: h.suggestion.basis.cost, action: h.action, adopted: h.adopted, reason: h.reason });
  check('②-5 同笔净销只计一次，人工未核不计入，已释放 0', { city: 1800, s4: 700, laborCounted: 0, released: 0, signReleased: false }, Object.assign(once(R), { signReleased: s2.released }));
  // ②b：人工已核，但可比基准 W2 待核
  const L2 = build(memStore(), { laborVerified: true, w2Pending: true }), v2 = L2.investmentAdvice(ctxAt);
  check('②b 可比基准待核 → 暂缓追加，列原件与岗位', { action: 'wait', item: '可比无活动窗口 POS 原件（原件缺失）', role: '区域销售运营' }, (() => { const it = v2.items.find(x => x.what.indexOf('可比无活动窗口') === 0); return { action: v2.action, item: it.what, role: it.role }; })());
  const all = R.state.events.concat(L2.state.events);
  const usesNew = (e) => ['storeStep', 'staffing'].includes(e.eventType) || (e.eventType === 'cost' && ('laborTreatment' in e.payload));
  const ver = (p, evs) => { const r = spawnSync('python3', ['-I', '-c', 'import sys,json\nfrom jsonschema import Draft202012Validator,FormatChecker\ns,ev=json.load(sys.stdin)\nv=Draft202012Validator(s,format_checker=FormatChecker())\nprint(json.dumps([e["id"] for e in ev if not v.is_valid(e)]))'], { input: JSON.stringify([JSON.parse(fs.readFileSync(p, 'utf8')), evs]), encoding: 'utf8' }); if (r.status) throw Error(r.stderr); return JSON.parse(r.stdout); };
  check('S 两例事件通过 v1.2 候选；其余通过 v1.1', [[], []], [ver(V12, all), ver(V11, all.filter(e => !usesNew(e)))]);
}
console.log(JSON.stringify({ classification: 'ASSUMPTION', suite: '城市经理建议一致性（核心）', passed: results.length, results }, null, 1));
