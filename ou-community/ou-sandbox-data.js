/*
 * ICA 小区投资模块 · 沙箱数据（全部 ASSUMPTION）
 * 一个经营决定：吴所村占位小区 × 一支 SKU × 一个档期 × 同一条原 L6 任务。
 * ID 沿用交接包 v1.1（04 样例与 03 回放）：SIM-NJ / NJ-C01 / NJ-01 / SIM-D1-D2 / SIM-L6-WSC / SIM-TGT-WSC。
 * 花名册与授权是模拟会话，CloudBase 真实身份未接通（UNKNOWN）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OUSandbox = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CTX = {
    city: 'SIM-NJ', community: 'NJ-C01', brand: null, sku: 'NJ-01', pack: null,
    channel: null, node: 'SIM-WSC', period: 'SIM-D1-D2', lifecycle: null,
    task: 'SIM-L6-WSC', target: 'SIM-TGT-WSC'
  };

  var LABELS = {
    'SIM-NJ': '南京（占位城市）',
    'NJ-C01': '吴所村（占位小区）',
    'SIM-OTHER': '其他小区',
    'NJ-01': 'NJ-01（占位 SKU）',
    'SIM-D1-D2': '档期 2026-12-01～12-02（占位）',
    'SIM-WSC': '吴所村社区店（占位门店）',
    'SIM-L6-WSC': '原 L6 任务 SIM-L6-WSC',
    'SIM-TGT-WSC': '城市目标 SIM-TGT-WSC',
    matched: '目标小区', other: '其他小区', pending: '待归属'
  };

  // 花名册：登录工号（CloudBase mock 的 login_id）→ 岗位、城市、责任范围
  var ROSTER = [
    { person: 'SIM-BA-01', name: '美顾·占位A', role: '美顾', city: 'SIM-NJ', scope: 'NJ-C01' },
    { person: 'SIM-BA-02', name: '美顾·占位B', role: '美顾', city: 'SIM-NJ', scope: 'NJ-C01' },
    { person: 'SIM-CH-01', name: '渠道负责人·占位', role: '渠道负责人', city: 'SIM-NJ', scope: 'NJ-C01' },
    { person: 'SIM-OPS-01', name: '区域销售运营·占位', role: '区域销售运营', city: 'SIM-NJ', scope: '*' },
    { person: 'SIM-FIN-01', name: '财务核验·占位', role: '财务', city: 'SIM-NJ', scope: '*' },
    { person: 'SIM-M', name: '城市经理·占位', role: '城市经理', city: 'SIM-NJ', scope: 'NJ-C01' },
    { person: 'SIM-TGT-01', name: '目标维护岗·占位', role: '目标维护岗', city: 'SIM-NJ', scope: '*' },
    { person: 'SIM-BUDGET-SVC', name: '预算端·模拟', role: '预算端', city: 'SIM-NJ', scope: '*' },
    // v1.3 候选：社区体验活动推广组（消体组）负责人；业务授权管理岗（沙箱模拟授权）
    { person: 'SIM-EL-01', name: '消体负责人·占位', role: '消体负责人', city: 'SIM-NJ', scope: 'NJ-C01' },
    { person: 'SIM-AUTHZ-01', name: '业务授权管理岗·占位', role: '业务授权管理岗', city: 'SIM-NJ', scope: '*' }
  ];

  // 本场（ASSUMPTION）：目标品牌名与卖点为沙箱占位，可替换
  var BRANDS = { 'SIM-BRAND-01': '六月鲜' };
  var ACTIVITY = {
    ref: 'SIM-ACT-WSC-01', team: '社区体验活动推广组（消体组）', owner: 'SIM-EL-01', brandRef: 'SIM-BRAND-01',
    theme: '吴所村一碗好面：葱油拌面现场体验', sellingPoint: '零添加防腐剂，鲜味来自酿造（占位卖点）',
    placeRef: 'SIM-PLACE-WSC-SQ', placeLabel: '吴所村社区广场（占位）', scheduledAt: '2026-12-01T10:00:00+08:00'
  };

  // 授权登记表（与 03 相同）；测试夹具可切到「过期」「限额 100」
  var GRANT_BASE = { id: 'SIM-AUTH', person: 'SIM-M', end: '2026-12-31', cap: 200 };
  var FIXTURES = {
    normal: { label: '正常（截至 2026-12-31，限额 200）', grant: { end: '2026-12-31', cap: 200 } },
    expired: { label: '授权已过期（截至 2026-12-01）', grant: { end: '2026-12-01', cap: 200 } },
    cap100: { label: '限额 100（申请 180 超限）', grant: { end: '2026-12-31', cap: 100 } }
  };

  // 交接包 04 原样七行（只换导入人署名为登录的区域销售运营）
  var POS_ROWS = [
    ['SIM-E1', 'SIM-POS', 'SRC-1', 'NJ-C01', '线下', '2026-12-01T08:00:00+08:00', { orderLine: 'NJ-S1', kind: 'sale', originalLine: null, amount: 600, areaStatus: 'matched', effectiveDay: '2026-12-01', saleChannel: '线下', fulfilNode: 'SIM-WSC', tradeLineKey: 'SIM-TX-NJ-S1' }],
    ['SIM-E2', 'SIM-POS', 'SRC-2', 'SIM-OTHER', '线下', '2026-12-01T08:00:00+08:00', { orderLine: 'NJ-S2', kind: 'sale', originalLine: null, amount: 200, areaStatus: 'other', effectiveDay: '2026-12-01', saleChannel: '线下', fulfilNode: 'SIM-WSC', tradeLineKey: 'SIM-TX-NJ-S2' }],
    ['SIM-E3', 'SIM-POS', 'SRC-3', null, '线下', '2026-12-01T08:00:00+08:00', { orderLine: 'NJ-S3', kind: 'sale', originalLine: null, amount: 100, areaStatus: 'pending', effectiveDay: '2026-12-01', saleChannel: '线下', fulfilNode: 'SIM-WSC', tradeLineKey: 'SIM-TX-NJ-S3' }],
    ['SIM-E4', 'SIM-O2O', 'SRC-4', 'NJ-C01', 'O2O', '2026-12-02T08:00:00+08:00', { orderLine: 'NJ-S4', kind: 'sale', originalLine: null, amount: 700, areaStatus: 'matched', effectiveDay: '2026-12-02', saleChannel: 'O2O', fulfilNode: 'SIM-WSC', tradeLineKey: 'SIM-TX-NJ-S4' }],
    ['SIM-E5', 'SIM-WMS', 'SRC-5', 'NJ-C01', 'O2O', '2026-12-02T08:00:00+08:00', { orderLine: 'NJ-S4', kind: 'fulfil', originalLine: null, amount: 700, areaStatus: 'matched', effectiveDay: '2026-12-02', saleChannel: 'O2O', fulfilNode: 'SIM-WSC', tradeLineKey: 'SIM-TX-NJ-S4' }],
    ['SIM-E6', 'SIM-RET', 'SRC-6', 'NJ-C01', '线下', '2026-12-02T08:00:00+08:00', { orderLine: 'NJ-R1', kind: 'refund', originalLine: 'SIM-TX-NJ-S1', amount: 100, areaStatus: 'matched', effectiveDay: '2026-12-02', saleChannel: '线下', fulfilNode: 'SIM-WSC', tradeLineKey: 'SIM-TX-NJ-R1' }],
    ['SIM-E7', 'SIM-POS', 'SRC-7', null, '线下', '2026-12-02T08:00:00+08:00', { orderLine: 'NJ-S5', kind: 'sale', originalLine: null, amount: 300, areaStatus: 'pending', effectiveDay: '2026-12-02', saleChannel: '线下', fulfilNode: 'SIM-WSC', tradeLineKey: 'SIM-TX-NJ-S5' }]
  ];

  function posEvents(Core, actorPerson) {
    return POS_ROWS.map(function (r) {
      return Core.makeEvent({
        id: r[0], sourceSystem: r[1], sourceLine: r[2], eventType: 'pos',
        context: { city: 'SIM-NJ', community: r[3], sku: 'NJ-01', channel: r[4], node: 'SIM-WSC', period: 'SIM-D1-D2', task: 'SIM-L6-WSC', target: 'SIM-TGT-WSC' },
        actorRole: '区域销售运营', actorPerson: actorPerson === undefined ? null : actorPerson, observedAt: r[5], payload: Core.clone(r[6])
      });
    });
  }

  // 首次打开时由目标维护岗写入原目标与原 L6 任务（沙箱种子）；已有底账时只补缺的种子行
  function seed(Core, ledger) {
    var s = { person: 'SIM-TGT-01' };
    if (ledger.taskOf(CTX.task)) { seedExtras(Core, ledger, s); return false; }
    ledger.write(s, Core.makeEvent({
      id: 'SIM-TGT-WSC-v1', sourceSystem: 'SIM-TARGET', sourceLine: 'TGT-WSC', eventType: 'target',
      context: { city: 'SIM-NJ', community: 'NJ-C01', sku: 'NJ-01', period: 'SIM-D1-D2', task: CTX.task, target: CTX.target },
      actorRole: '目标维护岗', actorPerson: 'SIM-TGT-01', observedAt: '2026-11-30T09:00:00+08:00',
      payload: { targetRef: 'SIM-TGT-WSC', oldVersion: null, effectiveAt: '2026-12-01T00:00:00+08:00', approvalRef: 'SIM-TGT-APPROVAL' }
    }));
    ledger.write(s, Core.makeEvent({
      id: 'SIM-L6-WSC-v1', sourceSystem: 'SIM-ICA', sourceLine: 'L6-WSC', eventType: 'task',
      context: { city: 'SIM-NJ', community: 'NJ-C01', sku: 'NJ-01', node: 'SIM-WSC', period: 'SIM-D1-D2', task: CTX.task, target: CTX.target },
      actorRole: '目标维护岗', actorPerson: 'SIM-TGT-01', observedAt: '2026-11-30T09:00:00+08:00',
      payload: { action: '吴所村社区体验：试吃、介绍购买触点、登记自愿跟进', assignee: 'SIM-BA-01', resultDue: '2026-12-02T20:00:00+08:00', goalRef: 'SIM-TGT-WSC' }
    }));
    seedExtras(Core, ledger, s);
    return true;
  }
  // v1.1 补验种子：同一原任务的第二位执行人（多人交付）；目标第二版已批、12-10 生效（查看时点取有效版本）
  function seedExtras(Core, ledger, s) {
    if (!ledger.current('SIM-ICA', 'L6-WSC-BA02', 'task')) ledger.write(s, Core.makeEvent({
      id: 'SIM-L6-WSC-BA02-v1', sourceSystem: 'SIM-ICA', sourceLine: 'L6-WSC-BA02', eventType: 'task',
      context: { city: 'SIM-NJ', community: 'NJ-C01', sku: 'NJ-01', node: 'SIM-WSC', period: 'SIM-D1-D2', task: CTX.task, target: CTX.target },
      actorRole: '目标维护岗', actorPerson: 'SIM-TGT-01', observedAt: '2026-11-30T09:05:00+08:00',
      payload: { action: '吴所村社区体验（第二位执行人）：O2O 下单引导', assignee: 'SIM-BA-02', resultDue: '2026-12-02T20:00:00+08:00', goalRef: 'SIM-TGT-WSC' }
    }));
    if (!ledger.current('SIM-ICA', 'L6-WSC-EL', 'task')) ledger.write(s, Core.makeEvent({
      id: 'SIM-L6-WSC-EL-v1', sourceSystem: 'SIM-ICA', sourceLine: 'L6-WSC-EL', eventType: 'task',
      context: { city: 'SIM-NJ', community: 'NJ-C01', sku: 'NJ-01', node: 'SIM-WSC', period: 'SIM-D1-D2', task: CTX.task, target: CTX.target },
      actorRole: '目标维护岗', actorPerson: 'SIM-TGT-01', observedAt: '2026-11-30T09:10:00+08:00',
      payload: { action: '消体组：吴所村场次 SIM-ACT-WSC-01 接单、设计主题、组织体验并提交交付（本场唯一 A）', assignee: 'SIM-EL-01', resultDue: '2026-12-02T20:00:00+08:00', goalRef: 'SIM-TGT-WSC' }
    }));
    var t = ledger.current('SIM-TARGET', 'TGT-WSC', 'target');
    if (t && t.version === 1) ledger.write(s, Core.makeEvent({
      id: 'SIM-TGT-WSC-v2', version: 2, previousRef: t.id, sourceSystem: 'SIM-TARGET', sourceLine: 'TGT-WSC', eventType: 'target',
      context: { city: 'SIM-NJ', community: 'NJ-C01', sku: 'NJ-01', period: 'SIM-D1-D2', task: CTX.task, target: CTX.target },
      actorRole: '目标维护岗', actorPerson: 'SIM-TGT-01', observedAt: '2026-12-05T09:00:00+08:00',
      payload: { targetRef: 'SIM-TGT-WSC', oldVersion: 'SIM-TGT-WSC-v1', effectiveAt: '2026-12-10T00:00:00+08:00', approvalRef: 'SIM-TGT-APPROVAL-2' }
    }));
  }

  // 旧记录：上线前的经营建议，缺原任务与目标（只读，显示待补）
  var LEGACY = [{
    id: 'LEGACY-DEC-2026-10', version: 1, previousRef: null, sourceSystem: 'LEGACY-ICA', sourceLine: 'OLD-1', eventType: 'decision', classification: 'ASSUMPTION',
    context: { city: 'SIM-NJ', community: 'NJ-C01', brand: null, sku: 'NJ-01', pack: null, channel: null, node: null, period: '2026-10', lifecycle: null, task: null, target: null },
    actorRole: '城市经理', actorPerson: null, observedAt: null, submittedAt: null, receivedAt: null, currency: 'CNY', evidence: [],
    payload: { action: 'repeat', basisRefs: [], reason: '旧版建议（无原任务）', nextReview: null, authorityRef: null, state: 'suggested' }
  }];

  LABELS['SIM-ACT-WSC-01'] = '吴所村场次 SIM-ACT-WSC-01'; LABELS['SIM-PLACE-WSC-SQ'] = ACTIVITY.placeLabel; LABELS['SIM-BRAND-01'] = BRANDS['SIM-BRAND-01'];
  return { BRANDS: BRANDS, ACTIVITY: ACTIVITY, CTX: CTX, LABELS: LABELS, ROSTER: ROSTER, GRANT_BASE: GRANT_BASE, FIXTURES: FIXTURES, POS_ROWS: POS_ROWS, posEvents: posEvents, seed: seed, LEGACY: LEGACY };
});
