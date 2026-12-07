// 消体负责人一场（v0.2 CANDIDATE）· 核心层三例；输入均为 ASSUMPTION
// ① 只体验也能完成  ② 购买与活动归属分别验  ③ 现场售卖逐笔验
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const Core = require('../ou-core.js');
const SB = require('../ou-sandbox-data.js');
const V11 = path.join(__dirname, '..', 'contract', 'v1.1', '02_Schema_v1.1_20261206_1926_KST.json');
const V13 = path.join(__dirname, '..', 'contract', 'v1.3-candidate', '02_Schema_v1.3-candidate.json');
const results = [], io = [];
function check(name, expected, actual, input) { assert.deepEqual(actual, expected, name); results.push(name); io.push({ case: name, input: input || null, output: actual }); }
let tick = 0;
const clock = () => '2026-12-07T09:' + String(Math.floor(tick / 60) % 60).padStart(2, '0') + ':' + String(tick++ % 60).padStart(2, '0') + '+09:00';
const L = Core.createLedger(null, { roster: SB.ROSTER, grants: () => [SB.GRANT_BASE], clock, brandNames: SB.BRANDS });
SB.seed(Core, L);
const C = SB.CTX, A = SB.ACTIVITY, BRAND = SB.BRANDS[A.brandRef];
const EL = { person: 'SIM-EL-01' }, BA = { person: 'SIM-BA-01' }, CH = { person: 'SIM-CH-01' }, OPS = { person: 'SIM-OPS-01' }, AZ = { person: 'SIM-AUTHZ-01' };
const ev = (o) => Core.makeEvent(Object.assign({ context: Object.assign({}, C) }, o));
const vEvid = (ref) => [{ evidenceId: 'SIM-EVID-ACT', sourceSystem: 'SIM-OPSV', reference: ref, objectId: ref, window: C.period, asOf: '2026-12-02T18:00:00+08:00', ownerRole: '区域销售运营', access: 'read', version: '1', verifier: 'SIM-OPS-01' }];
const activity = (extra, ver, prev) => ev({ id: 'SIM-ACT-WSC-01-v' + (ver || 1), version: ver || 1, previousRef: prev || null, sourceSystem: 'SIM-ICA', sourceLine: 'ACT-WSC-01', eventType: 'activity', actorRole: '消体负责人', actorPerson: 'SIM-EL-01', observedAt: '2026-11-30T16:00:00+08:00',
  payload: Object.assign({ activityRef: A.ref, ownerPersonRef: 'SIM-EL-01', theme: A.theme, brandRef: A.brandRef, sellingPoint: A.sellingPoint, placeRef: A.placeRef, scheduledAt: A.scheduledAt, sandboxSaleApprovalRef: null }, extra || {}) });
const dlv = (who, role) => ev({ id: 'SIM-DLVA-' + who.person, sourceSystem: 'SIM-ICA', sourceLine: 'DLVA-' + A.ref + '-' + who.person, eventType: 'delivery', actorRole: role, actorPerson: who.person, observedAt: '2026-12-01T12:30:00+08:00', payload: { taskRef: C.task, personRef: who.person, orderRef: null, verdict: 'submitted', activityRef: A.ref } });
const verify = (person, verdict, by) => ev({ id: 'SIM-VERA-' + person + '-' + verdict, sourceSystem: 'SIM-OPSV', sourceLine: 'VERA-' + A.ref + '-' + person, eventType: 'delivery', context: Object.assign({}, C, { community: null }), actorRole: by.role, actorPerson: by.person, observedAt: '2026-12-02T18:00:00+08:00', evidence: vEvid(person), payload: { taskRef: C.task, personRef: person, orderRef: null, verdict, activityRef: A.ref } });
const recall = (who, role, line, o0) => { const o = o0 || {}; const { version: _v, previousRef: _p, evidence: _e, brandResult: _b, pointResult: _r, ...pin } = o; const p = Object.assign({ activityRef: A.ref, respondentRef: 'R-001', stage: 'onSiteUnaided', plannedAt: null, actualAt: '2026-12-01T11:05:00+08:00', promptMode: 'unaided', answeredBy: 'resident', brandAnswer: 'none', statedBrand: null, pointAnswer: 'none', statedPoint: null, proofRef: 'SIM-AUDIO-' + line, status: 'active' }, pin);
  const r = L.recallResults(p, L.activityOf(A.ref)); return ev({ id: 'SIM-' + line + '-v' + (o.version || 1), version: o.version || 1, previousRef: o.previousRef || null, sourceSystem: 'SIM-RECALL', sourceLine: line, eventType: 'recall', actorRole: role, actorPerson: who.person, observedAt: p.actualAt || p.plannedAt, evidence: o.evidence || [], payload: Object.assign(p, { brandResult: o.brandResult || r.brandResult, pointResult: o.pointResult || r.pointResult }) }); };
const view = () => L.activityView(A.ref, '2026-12-07T09:30:00+09:00');

// ════ ① 只体验也能完成 ════
check('①-0 接单前状态为已分派', 'assigned', view().state);
check('①-1 消体负责人从原任务接单、填主题／品牌／目标卖点', 'STORED', L.write(EL, activity()).result, { theme: A.theme, brand: BRAND, sellingPoint: A.sellingPoint });
check('①-1 唯一 A：其他岗位不能立场次', '登录岗位无此写权限（美顾 不能写 activity）', L.write(BA, Object.assign(activity({ ownerPersonRef: 'SIM-BA-01' }), { actorRole: '美顾', actorPerson: 'SIM-BA-01' })).reason);
// 渠道负责人确认可购（带有效期与观察时间）
L.write(CH, ev({ id: 'SIM-CH-AV-1', sourceSystem: 'SIM-ICA', sourceLine: 'CH-AV-O2O', eventType: 'channel', context: Object.assign({}, C, { channel: 'O2O', node: 'SIM-WSC' }), actorRole: '渠道负责人', actorPerson: 'SIM-CH-01', observedAt: '2026-11-30T15:00:00+08:00', payload: { nodeRef: 'SIM-WSC/O2O', agreementRef: 'SIM-AGR-WSC-01', priceLadderRef: 'SIM-PRICE-NJ-01', resourceProofRef: 'SIM-O2O-LISTING-01', availability: 'available', validUntil: '2026-12-31T23:59:00+08:00' , purchaseEntry: 'SIM-平台 → 吴所村社区店 → NJ-01', addressChecked: true} }));
L.write(CH, ev({ id: 'SIM-CH-AV-2', sourceSystem: 'SIM-ICA', sourceLine: 'CH-AV-OFF', eventType: 'channel', context: Object.assign({}, C, { channel: '线下', node: 'SIM-WSC' }), actorRole: '渠道负责人', actorPerson: 'SIM-CH-01', observedAt: '2026-11-30T15:00:00+08:00', payload: { nodeRef: 'SIM-WSC/线下', agreementRef: 'SIM-AGR-WSC-01', priceLadderRef: 'SIM-PRICE-NJ-01', resourceProofRef: null, availability: 'available' } }));
check('①-2 可购：O2O 可购（e5dc1063 起须有下单入口并核对小区地址）；线下缺有效期显示待核', [['O2O', '可购'], ['线下', '待核（缺有效期）']], view().availability.map(x => [x.channel, x.status]));
// 居民只体验：不领样、不跟进、不入会
L.write(BA, ev({ id: 'SIM-EXP-ACT-1', sourceSystem: 'SIM-ICA', sourceLine: 'EXP-ACT-1', eventType: 'experience', actorRole: '美顾', actorPerson: 'SIM-BA-01', observedAt: '2026-12-01T11:00:00+08:00', payload: { taskRef: C.task, activityRef: A.ref, consentFollowupRef: null, visitorCount: 1, sampleQty: 0, sampleUnit: '份', memberRef: null } }));
check('①-3 美顾提交本人交付（演示）；负责人提交组织记录', ['STORED', 'STORED'], [L.write(BA, dlv(BA, '美顾')).result, L.write(EL, dlv(EL, '消体负责人')).result]);
check('①-3 不能替同事报交付', '只能提交本人交付，不能替同事报', L.write(EL, Object.assign(dlv(BA, '消体负责人'), { actorPerson: 'SIM-EL-01', sourceLine: 'DLVA-X' })).reason);
// 记忆：居民原话「我记得六月鲜，特点想不起来」
const said = '我记得' + BRAND + '，特点想不起来';
check('①-4 当场无提示：品牌正确回忆、卖点未回忆出', { brand: 'recalled', point: 'notRecalled' },
  (() => { L.write(BA, recall(BA, '美顾', 'RC-R001-ONSITE', { brandAnswer: 'named', statedBrand: BRAND, pointAnswer: 'cannotRecall' })); const r = view().recall.find(x => x.line === 'RC-R001-ONSITE'); return { brand: r.brandResult, point: r.pointResult }; })(), { residentSaid: said, stage: 'onSiteUnaided', promptMode: 'unaided' });
check('①-4b 只说「记得品牌」未给名称：品牌 UNKNOWN', { brand: 'UNKNOWN', point: 'UNKNOWN' },
  (() => { L.write(BA, recall(BA, '美顾', 'RC-R002-ONSITE', { respondentRef: 'R-002', brandAnswer: 'unnamed', pointAnswer: 'none' })); const r = view().recall.find(x => x.line === 'RC-R002-ONSITE'); return { brand: r.brandResult, point: r.pointResult }; })(), { residentSaid: '我记得品牌' });
check('①-4c 提示后作答不能记为当场无提示', '提示后作答不能记为当场无提示', L.write(BA, recall(BA, '美顾', 'RC-R004', { respondentRef: 'R-004', promptMode: 'aided', brandAnswer: 'named', statedBrand: BRAND })).reason);
check('①-4d 销售人员讲过的不能充当居民回答（受访者编号为员工）', '受访者不能是员工：销售人员讲过的内容不能充当居民回答', (() => { const x = recall(BA, '美顾', 'RC-STAFF', { brandAnswer: 'named', statedBrand: BRAND }); x.payload.respondentRef = 'SIM-BA-01'; return L.write(BA, x).reason; })());
// 约定复访但未复访
L.write(BA, recall(BA, '美顾', 'RC-R001-FU', { stage: 'followUp', plannedAt: '2026-12-09T15:00:00+08:00', actualAt: null, promptMode: null, brandAnswer: 'none', pointAnswer: 'none', proofRef: null }));
check('①-5 未复访：延后两项均 UNKNOWN；当场记录不变', { fu: ['UNKNOWN', 'UNKNOWN', '2026-12-09T15:00:00+08:00'], onsite: ['recalled', 'notRecalled'] },
  (() => { const v = view(); const f = v.recall.find(x => x.line === 'RC-R001-FU'), o = v.recall.find(x => x.line === 'RC-R001-ONSITE'); return { fu: [f.brandResult, f.pointResult, f.plannedAt], onsite: [o.brandResult, o.pointResult] }; })());
check('①-5b 复访不能覆盖当场记录', '复访不能覆盖当场记录（另起一条）', (() => { const cur = L.current('SIM-RECALL', 'RC-R001-ONSITE', 'recall'); const x = recall(BA, '美顾', 'RC-R001-ONSITE', { stage: 'followUp', plannedAt: '2026-12-09T15:00:00+08:00', version: cur.version + 1, previousRef: cur.id }); return L.write(BA, x).reason; })());
// V 独立核验交付；负责人自验被拒
check('①-6 负责人自验被拒', '不能核验交付（消体负责人 无核验权；负责人不得自验）', L.write(EL, Object.assign(verify('SIM-EL-01', 'verified', { role: '消体负责人', person: 'SIM-EL-01' }), { context: Object.assign({}, C) })).reason);
check('①-6b 运营不能核验本人提交（身份重合）', '拒绝自验：核验人与提交人相同', L.write(OPS, verify('SIM-OPS-01', 'verified', { role: '区域销售运营', person: 'SIM-OPS-01' })).reason);
check('①-6 V 核验两位交付 → 场次完成；净销无新增', { state: 'verified', completed: true, people: [['SIM-BA-01', 'verified'], ['SIM-EL-01', 'verified']], city: 1800 - 1800, choices: { records: 1, visitors: 1, samples: 0, sampleUnit: '份', consents: 0, members: 0 } },
  (() => { L.write(OPS, verify('SIM-BA-01', 'verified', { role: '区域销售运营', person: 'SIM-OPS-01' })); L.write(OPS, verify('SIM-EL-01', 'verified', { role: '区域销售运营', person: 'SIM-OPS-01' })); const v = view(); return { state: v.state, completed: v.completed, people: v.deliveries.map(d => [d.person, d.verdict]).sort(), city: L.projectPOS().city, choices: v.choices }; })());
// 补一条有依据的复访（提示方式另记）
L.write(BA, recall(BA, '美顾', 'RC-R001-FU', { stage: 'followUp', plannedAt: '2026-12-09T15:00:00+08:00', actualAt: '2026-12-09T15:20:00+08:00', promptMode: 'aided', brandAnswer: 'named', statedBrand: BRAND, pointAnswer: 'named', statedPoint: '说是没有防腐剂', proofRef: 'SIM-AUDIO-FU-R001', version: 2, previousRef: L.current('SIM-RECALL', 'RC-R001-FU', 'recall').id }));
const fuCur = L.current('SIM-RECALL', 'RC-R001-FU', 'recall'), fuV = Core.clone(fuCur);
Object.assign(fuV, { id: fuCur.id + '-V', version: 3, previousRef: fuCur.id, actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', evidence: vEvid('RC-R001-FU'), submittedAt: null, receivedAt: null }); fuV.payload.pointResult = 'recalled';
L.write(OPS, fuV);
check('①-7 复访另行显示时点与两个结果（V 核定卖点），原未复访记录可追', { at: '2026-12-09T15:20:00+08:00', prompt: 'aided', brand: 'recalled', point: 'recalled', verified: true, versions: 3, onsite: ['recalled', 'notRecalled'] },
  (() => { const v = view(), f = v.recall.find(x => x.line === 'RC-R001-FU'), o = v.recall.find(x => x.line === 'RC-R001-ONSITE'); return { at: f.actualAt, prompt: f.promptMode, brand: f.brandResult, point: f.pointResult, verified: f.verified, versions: f.history, onsite: [o.brandResult, o.pointResult] }; })(), { residentSaid: '（复访，提示后）记得' + BRAND + '，说是没有防腐剂' });
// 撤去全部反馈
for (const line of ['RC-R001-ONSITE', 'RC-R002-ONSITE', 'RC-R001-FU']) { const cur = L.current('SIM-RECALL', line, 'recall'); if (!cur) continue; const w = Core.clone(cur); Object.assign(w, { id: cur.id + '-W', version: cur.version + 1, previousRef: cur.id, actorRole: '区域销售运营', actorPerson: 'SIM-OPS-01', submittedAt: null, receivedAt: null }); w.payload.status = 'withdrawn'; L.write(OPS, w); }
check('①-8 撤去全部反馈：结果均 UNKNOWN；已核活动交付仍完成', { all: true, completed: true }, (() => { const v = view(); return { all: v.recall.every(r => r.brandResult === 'UNKNOWN' && r.pointResult === 'UNKNOWN'), completed: v.completed }; })());

// ════ ② 购买与活动归属分别验 ════
const rows = SB.posEvents(Core, 'SIM-OPS-01'); rows.forEach(r => L.write(OPS, r));
const attr = (state, ver, prev, by) => ev({ id: 'SIM-ATTR-S4-v' + ver, version: ver, previousRef: prev, sourceSystem: 'SIM-ICA', sourceLine: 'ATTR-' + A.ref + '-S4', eventType: 'attribution', actorRole: by.role, actorPerson: by.person, observedAt: '2026-12-02T19:00:00+08:00', evidence: state === 'verified' ? vEvid('SIM-COUPON-ACT01') : [], payload: { activityRef: A.ref, tradeLineKey: 'SIM-TX-NJ-S4', proofRef: 'SIM-COUPON-ACT01（本场专属入口券码）', state } });
const s2 = () => { const v = view(); return { channelO2O: L.channelNet('O2O', C.period), attributed: v.attributedVerified, line: v.attribution.map(x => [x.key, x.state, x.net]), city: L.projectPOS().city }; };
L.write(EL, attr('pending', 1, null, { role: '消体负责人', person: 'SIM-EL-01' }));
check('②-1 线上成交 700＋门店履约 700：渠道净销 700；关联待核时本场 0', { channelO2O: 700, attributed: 0, line: [['SIM-TX-NJ-S4', 'pending', 700]], city: 1800 }, s2(), { pos: ['SIM-E4 O2O 成交 700', 'SIM-E5 门店履约 700（同交易键）'], proof: 'SIM-COUPON-ACT01' });
check('②-1b 负责人不能自核归属', '活动归属只能由区域销售运营核定或撤证', L.write(EL, attr('verified', 2, 'SIM-ATTR-S4-v1', { role: '消体负责人', person: 'SIM-EL-01' })).reason);
L.write(OPS, attr('verified', 2, 'SIM-ATTR-S4-v1', { role: '区域销售运营', person: 'SIM-OPS-01' }));
check('②-2 V 核验关联证据：本场归属 700，渠道净销仍 700', { channelO2O: 700, attributed: 700, line: [['SIM-TX-NJ-S4', 'verified', 700]], city: 1800 }, s2());
L.write(OPS, attr('withdrawn', 3, 'SIM-ATTR-S4-v2', { role: '区域销售运营', person: 'SIM-OPS-01' }));
check('②-3 撤去关联依据：本场行转待核，700 移出本场已核；渠道净销仍 700；版本可追', { channelO2O: 700, attributed: 0, line: [['SIM-TX-NJ-S4', '待核（已撤证）', 700]], city: 1800, versions: 3 }, Object.assign(s2(), { versions: view().attribution[0].versions }));
check('②-4 POS 重送：全部判重复，不增账', rows.map(() => 'DUPLICATE'), rows.map(r => L.write(OPS, r).result));
check('②-5 样品、体验、跟进、入会沿各自记录；归属不入财务增量', { choices: { records: 1, visitors: 1, samples: 0, sampleUnit: '份', consents: 0, members: 0 }, cost: null, budget: 0 }, { choices: view().choices, cost: L.financeInputs(C).cost, budget: L.moneyTrail(C).released });

// ════ ③ 现场售卖逐笔验 ════
const approval = (ref, o, ver, prev) => ev({ id: 'SIM-' + ref + '-v' + (ver || 1), version: ver || 1, previousRef: prev || null, sourceSystem: 'SIM-AUTHZ', sourceLine: ref, eventType: 'saleApproval', actorRole: '业务授权管理岗', actorPerson: 'SIM-AUTHZ-01', observedAt: '2026-11-30T18:00:00+08:00',
  payload: Object.assign({ approvalRef: ref, activityRef: A.ref, placeRef: A.placeRef, sku: 'NJ-01', grantedRoles: ['消体负责人', '美顾'], source: 'SIM-授权来源（ASSUMPTION；真实来源 UNKNOWN）', issuedAt: '2026-11-30T18:00:00+08:00', validFrom: '2026-12-01T09:00:00+08:00', validTo: '2026-12-01T17:00:00+08:00', revoked: false }, o || {}) });
let n = 0;
const sale = (who, role, o) => L.write(who, ev({ id: 'SIM-SALE-' + (++n), sourceSystem: 'SIM-ICA', sourceLine: 'SALE-' + n, eventType: 'onsiteSale', actorRole: role, actorPerson: who.person, observedAt: (o && o.soldAt) || '2026-12-01T11:30:00+08:00',
  payload: Object.assign({ activityRef: A.ref, approvalRef: null, tradeLineKey: 'SIM-TX-ONSITE-' + n, amount: 25, placeRef: A.placeRef, soldAt: '2026-12-01T11:30:00+08:00' }, o || {}) }));
check('③-1 默认关闭：无凭证拒绝', '现场售卖默认关闭：无授权凭证', sale(EL, '消体负责人').reason);
check('③-1b 非授权管理岗不能登记授权', '登录岗位无此写权限（消体负责人 不能写 saleApproval）', L.write(EL, Object.assign(approval('SIM-SALE-AUTH-X'), { actorRole: '消体负责人', actorPerson: 'SIM-EL-01' })).reason);
L.write(AZ, approval('SIM-SALE-AUTH-LATE', { issuedAt: '2026-12-01T12:00:00+08:00' }));
L.write(AZ, approval('SIM-SALE-AUTH-OTHER', { activityRef: 'SIM-ACT-OTHER' }));
L.write(AZ, approval('SIM-SALE-AUTH-OK'));
check('③-2 负责人在本场开启前：凭证有效但本场未开启 → 拒绝', '本场未开启现场售卖（默认关闭）', sale(EL, '消体负责人', { approvalRef: 'SIM-SALE-AUTH-OK' }).reason);
const a1 = L.activityOf(A.ref);
check('③-3 负责人引用有效授权开启本场', 'STORED', L.write(EL, activity({ sandboxSaleApprovalRef: 'SIM-SALE-AUTH-OK' }, a1.version + 1, a1.id)).result);
check('③-4 事后签发 → 拒绝', '授权须早于交易（签发 2026-12-01T12:00:00+08:00，交易 2026-12-01T11:30:00+08:00）', sale(EL, '消体负责人', { approvalRef: 'SIM-SALE-AUTH-LATE' }).reason);
// 事后签发的单独判定：把本场开关指向晚签授权（模拟误开），网关仍按签发时间拒绝
const fake = (() => { const s = Core.createLedger(null, { roster: SB.ROSTER, grants: () => [SB.GRANT_BASE], clock, brandNames: SB.BRANDS }); SB.seed(Core, s); s.write(EL, activity()); s.write(AZ, approval('SIM-SALE-AUTH-LATE', { issuedAt: '2026-12-01T12:00:00+08:00' })); const c = s.activityOf(A.ref); s.write(EL, activity({ sandboxSaleApprovalRef: 'SIM-SALE-AUTH-LATE' }, 2, c.id));
  return s.write(EL, ev({ id: 'SIM-SALE-L', sourceSystem: 'SIM-ICA', sourceLine: 'SALE-L', eventType: 'onsiteSale', actorRole: '消体负责人', actorPerson: 'SIM-EL-01', observedAt: '2026-12-01T11:30:00+08:00', payload: { activityRef: A.ref, approvalRef: 'SIM-SALE-AUTH-LATE', tradeLineKey: 'SIM-TX-ONSITE-L', amount: 25, placeRef: A.placeRef, soldAt: '2026-12-01T11:30:00+08:00' } })).reason; })();
check('③-4b 事后签发（签发 12:00，交易 11:30）→ 拒绝', '授权须早于交易（签发 2026-12-01T12:00:00+08:00，交易 2026-12-01T11:30:00+08:00）', fake);
check('③-5 错场 → 拒绝', '错场：授权不属于本场', sale(EL, '消体负责人', { approvalRef: 'SIM-SALE-AUTH-OTHER' }).reason);
check('③-5b 错地点 → 拒绝', '错地点：授权地点为 SIM-PLACE-WSC-SQ', sale(EL, '消体负责人', { approvalRef: 'SIM-SALE-AUTH-OK', placeRef: 'SIM-PLACE-ELSEWHERE' }).reason);
check('③-6 过期（17:30 超出 09:00–17:00）→ 拒绝', '不在授权有效时段（已过期或未生效）', sale(EL, '消体负责人', { approvalRef: 'SIM-SALE-AUTH-OK', soldAt: '2026-12-01T17:30:00+08:00' }).reason);
check('③-6b 岗位不在授权范围（渠道负责人无写权）→ 拒绝', '登录岗位无此写权限（渠道负责人 不能写 onsiteSale）', sale(CH, '渠道负责人', { approvalRef: 'SIM-SALE-AUTH-OK' }).reason);
const ok = sale(BA, '美顾', { approvalRef: 'SIM-SALE-AUTH-OK', tradeLineKey: 'SIM-TX-ONSITE-OK', amount: 25 });
check('③-7 有效事前模拟授权：允许模拟交易，待 POS 原行，不计净销', { result: 'STORED', state: '模拟交易已记录，待 POS 原行（不计净销）', city: 1800 }, { result: ok.result, state: view().onsiteSales.find(x => x.key === 'SIM-TX-ONSITE-OK').state, city: L.projectPOS().city },
  { approvalRef: 'SIM-SALE-AUTH-OK', role: '美顾', place: A.placeRef, sku: 'NJ-01', soldAt: '2026-12-01T11:30:00+08:00', issuedAt: '2026-11-30T18:00:00+08:00', valid: '2026-12-01 09:00–17:00' });
const ap = L.approvalOf('SIM-SALE-AUTH-OK');
L.write(AZ, approval('SIM-SALE-AUTH-OK', { revoked: true }, ap.version + 1, ap.id));
check('③-8 撤销后下一笔 → 拒绝', '授权已撤销', sale(BA, '美顾', { approvalRef: 'SIM-SALE-AUTH-OK', soldAt: '2026-12-01T12:00:00+08:00' }).reason);
check('③-9 前后均不生成真实销售授权、预算释放或下一档决定', { decisions: 0, receipts: 0, released: 0, saleOpen: false }, { decisions: L.latest(e => e.eventType === 'decision').length, receipts: L.latest(e => e.eventType === 'budgetReceipt').length, released: L.moneyTrail(C).released, saleOpen: view().saleOpen });

// ── Schema：新事件按 v1.3 候选；未用新类型／新字段的仍按 v1.1 ──
const newKinds = ['storeStep', 'staffing', 'activity', 'recall', 'attribution', 'saleApproval', 'onsiteSale'];
const usesNew = (e) => newKinds.includes(e.eventType) || (e.eventType === 'cost' && 'laborTreatment' in e.payload) || (e.eventType === 'delivery' && 'activityRef' in e.payload) || (e.eventType === 'experience' && 'visitorCount' in e.payload) || (e.eventType === 'channel' && 'availability' in e.payload);
const ver = (p, evs) => { const r = spawnSync('python3', ['-I', '-c', 'import sys,json\nfrom jsonschema import Draft202012Validator,FormatChecker\ns,ev=json.load(sys.stdin)\nv=Draft202012Validator(s,format_checker=FormatChecker())\nprint(json.dumps([e["id"] for e in ev if not v.is_valid(e)]))'], { input: JSON.stringify([JSON.parse(fs.readFileSync(p, 'utf8')), evs]), encoding: 'utf8' }); if (r.status) throw Error(r.stderr); return JSON.parse(r.stdout); };
const all = L.state.events;
if (process.env.OU_DUMP_EVENTS) fs.writeFileSync(process.env.OU_DUMP_EVENTS, JSON.stringify(all, null, 1));
check('S 全部 ' + all.length + ' 条通过 v1.3 候选；未用新字段的 ' + all.filter(e => !usesNew(e)).length + ' 条通过 v1.1', [[], []], [ver(V13, all), ver(V11, all.filter(e => !usesNew(e)))]);
if (process.argv[2] === '--io') fs.writeFileSync(process.argv[3], JSON.stringify({ classification: 'ASSUMPTION', brandUsed: BRAND, cases: io }, null, 1));
console.log(JSON.stringify({ classification: 'ASSUMPTION', suite: '消体负责人一场（核心）', passed: results.length, results }, null, 1));
