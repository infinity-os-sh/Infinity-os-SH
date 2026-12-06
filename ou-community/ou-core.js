/*
 * ICA 小区投资模块 · 核心（写入网关 + 四账投影 + 评估 + 签认）
 * 合同：《ICA 小区投资模块岗位页面与开发任务书》v1.1、交换 Schema v1.1（2026-12-06 19:26 KST，CANDIDATE）
 * 分类：全部业务数字 ASSUMPTION。真实身份、城市端四账、Target Graph、Budget Machine 未接通，回传状态记 UNKNOWN。
 * 说明：GitHub Pages 是静态托管，没有服务端。本文件的写入网关在沙箱里承担「服务端校验」的职责；
 *       生产须由 CloudBase 云函数（或城市端）执行同一套校验，当前 UNKNOWN。
 * 浏览器：window.OUCore；Node：require('./ou-core.js')。无外部依赖。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OUCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── 配置（阈值与系数是配置，不是业务真值）────────────────────────────
  var CONFIG = {
    classification: 'ASSUMPTION',
    grossBridge: 0.8,        // 模拟毛利桥接系数（任务书 03：0.8×0.5）
    contributionShare: 0.5,
    currency: 'CNY',
    budgetChannel: 'SIM-BUDGET' // 只有这个经认证的通道能写预算回执
  };

  var ROLES = {
    BA: '美顾', CH: '渠道负责人', OPS: '区域销售运营', FIN: '财务', CM: '城市经理', BUDGET: '预算端', TGT: '目标维护岗'
  };

  // 岗位可写的事件类型（写入网关按登录岗位校验）
  var WRITE_RIGHTS = {
    '美顾': ['experience', 'delivery'],
    '渠道负责人': ['channel'],
    '区域销售运营': ['pos', 'delivery', 'baseline'],
    '财务': ['cost', 'baseline'],
    '城市经理': ['decision'],
    '预算端': ['budgetReceipt'],
    '目标维护岗': ['target', 'task']
  };

  var CTX_KEYS = ['city', 'community', 'brand', 'sku', 'pack', 'channel', 'node', 'period', 'lifecycle', 'task', 'target'];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function refOf(e) { return [e.sourceSystem, e.sourceLine, e.eventType, e.version].join('/'); }
  function lineOf(e) { return [e.sourceSystem, e.sourceLine, e.eventType].join('/'); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function nowIso() {
    // 带时区偏移的本地时刻
    var d = new Date(), off = -d.getTimezoneOffset(), s = off >= 0 ? '+' : '-', a = Math.abs(off);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + s + p(Math.floor(a / 60)) + ':' + p(a % 60);
  }

  // ── 按 Schema v1.1 构造事件 ─────────────────────────────────────────
  function makeEvent(o) {
    var ctx = {};
    CTX_KEYS.forEach(function (k) { ctx[k] = (o.context && o.context[k] !== undefined) ? o.context[k] : null; });
    return {
      id: o.id,
      version: o.version || 1,
      previousRef: o.previousRef || null,
      sourceSystem: o.sourceSystem,
      sourceLine: o.sourceLine,
      eventType: o.eventType,
      classification: o.classification || CONFIG.classification,
      context: ctx,
      actorRole: o.actorRole,
      actorPerson: o.actorPerson === undefined ? null : o.actorPerson,
      observedAt: o.observedAt === undefined ? null : o.observedAt,
      submittedAt: o.submittedAt === undefined ? null : o.submittedAt,
      receivedAt: o.receivedAt === undefined ? null : o.receivedAt,
      currency: 'CNY',
      evidence: o.evidence || [],
      payload: o.payload
    };
  }

  // ── POS 投影（与交接包 03 的 project() 同一语义，保持 25 项回归可比）──────
  function projectPOS(records) {
    var days = {}, areas = {}, sales = new Map(), returns = new Map(), received = new Map(), conflicts = [];
    function diff(key, old, incoming) { conflicts.push({ key: key, old: old, incoming: incoming, state: '待核' }); }
    records.forEach(function (r) {
      if (r.eventType !== 'pos') return;
      var p = r.payload, k = p.tradeLineKey, ref = refOf(r);
      if (received.has(ref)) { var prev = received.get(ref); if (!same(prev, r)) diff(ref, prev.payload.amount, p.amount); return; }
      received.set(ref, r);
      if (p.kind === 'refund') { if (!returns.has(k)) returns.set(k, r); else if (returns.get(k).payload.amount !== p.amount) diff(k, returns.get(k).payload.amount, p.amount); return; }
      if (p.kind === 'sale') { if (!sales.has(k)) sales.set(k, r); else if (sales.get(k).payload.amount !== p.amount) diff(k, sales.get(k).payload.amount, p.amount); }
    });
    received.forEach(function (r) {
      var p = r.payload;
      if (p.kind === 'fulfil' && sales.has(p.tradeLineKey) && sales.get(p.tradeLineKey).payload.amount !== p.amount) diff(p.tradeLineKey, sales.get(p.tradeLineKey).payload.amount, p.amount);
    });
    function post(day, area, amount) { days[day] = (days[day] || 0) + amount; areas[area] = (areas[area] || 0) + amount; }
    var refunded = new Map(), lines = [];
    sales.forEach(function (r) { post(r.payload.effectiveDay, r.payload.areaStatus, r.payload.amount); lines.push({ key: r.payload.tradeLineKey, kind: 'sale', amount: r.payload.amount, day: r.payload.effectiveDay, area: r.payload.areaStatus, channel: r.payload.saleChannel, node: r.payload.fulfilNode, source: refOf(r) }); });
    returns.forEach(function (r) {
      var p = r.payload, orig = sales.get(p.originalLine), sum = (refunded.get(p.originalLine) || 0) + p.amount;
      if (!orig || sum > orig.payload.amount) { diff(p.originalLine, orig ? orig.payload.amount : null, p.amount); return; }
      refunded.set(p.originalLine, sum); post(p.effectiveDay, orig.payload.areaStatus, -p.amount);
      lines.push({ key: p.tradeLineKey, kind: 'refund', amount: -p.amount, day: p.effectiveDay, area: orig.payload.areaStatus, channel: p.saleChannel, node: p.fulfilNode, original: p.originalLine, source: refOf(r) });
    });
    var fulfils = [];
    received.forEach(function (r) { if (r.payload.kind === 'fulfil') fulfils.push({ key: r.payload.tradeLineKey, amount: r.payload.amount, node: r.payload.fulfilNode, countedWith: sales.has(r.payload.tradeLineKey) ? r.payload.tradeLineKey : null, source: refOf(r) }); });
    var city = Object.keys(days).reduce(function (a, d) { return a + days[d]; }, 0);
    return { days: days, areas: areas, city: city, conflicts: conflicts, lines: lines, fulfils: fulfils };
  }

  // ── 评估（与交接包 03 的 assess() 同一语义；缺件带责任岗位）───────────
  function assess(matched, cost, loss, windows, quality) {
    quality = quality || 'ok';
    var bridge = CONFIG.grossBridge * CONFIG.contributionShare;
    var missing = [], items = [];
    if (cost === null) { missing.push('本档投入核销原件｜财务核验岗'); items.push({ what: '本档投入核销原件', role: '财务核验岗' }); }
    if (loss === null) { missing.push('渠道迁移及漏损核对原件｜财务核验岗'); items.push({ what: '渠道迁移及漏损核对原件', role: '财务核验岗' }); }
    var values = windows.map(function (v, i) { return i === 1 && quality !== 'ok' ? null : v; });
    if (values.indexOf(null) >= 0) { missing.push('可比无活动窗口 POS 原件（' + quality + '）｜区域销售运营'); items.push({ what: '可比无活动窗口 POS 原件（' + quality + '）', role: '区域销售运营' }); }
    var gains = values.map(function (v) { return v === null || loss === null || cost === null ? null : Math.round(((matched - v - loss) * bridge - cost) * 100) / 100; });
    var roi = gains.map(function (g) { return g === null || !cost ? 'UNKNOWN' : Math.round(100 * g / cost) + '%'; });
    var known = gains.filter(function (g) { return g !== null; });
    var notice = missing.length ? '暂缓追加｜' + missing.join('；')
      : Math.min.apply(null, gains) > 0 ? '同规模再试' : Math.max.apply(null, gains) < 0 ? '停止原配置' : '暂缓追加｜跨线或保本';
    return {
      gain: gains, roi: roi,
      line: loss === null || cost === null ? 'UNKNOWN' : matched - loss - cost / bridge,
      notice: notice,
      double: values.indexOf(null) >= 0 ? '待核' : missing.length ? '待补证' : '可比',
      autoAuthorization: false,
      missingItems: items,
      knownGains: known
    };
  }

  // ── 签认检查（与交接包 03 的 sign() 同一顺序与原因文本）───────────────
  function signCheck(e, identity, grant, at, verifiedEvidence, structOk) {
    if (!e.context.task || !e.context.target) return '缺原任务或目标';
    if (structOk === false) return !e.payload.authorityRef ? '缺授权引用' : '缺签认依据';
    if (!e.payload.authorityRef) return '缺授权引用';
    if (!e.payload.basisRefs || !e.payload.basisRefs.length) return '缺签认依据';
    if (!identity || identity.role !== '城市经理' || (grant && identity.person !== grant.person)) return '登录岗位无签认权';
    if (identity.city !== e.context.city || identity.scope !== e.context.community) return '责任范围不符';
    if (!grant || e.payload.authorityRef !== grant.id || at > grant.end) return '授权无效或过期';
    if (e.payload.requestedAmount > grant.cap) return '超过授权限额';
    if (!e.payload.basisRefs.every(function (k) { return verifiedEvidence.indexOf(k) >= 0; })) return '依据未核实';
    return '模拟经营签认';
  }

  // ── 底账（追加写，按版本幂等）─────────────────────────────────────────
  // storage: { load(): state|null, save(state) }；不给时只在内存里
  function createLedger(storage, opts) {
    opts = opts || {};
    var roster = opts.roster || [];
    var grants = opts.grants || [];
    var clock = opts.clock || nowIso;
    var st = (storage && storage.load && storage.load()) || null;
    if (!st || !Array.isArray(st.events)) st = { events: [], conflicts: [], audit: [], activities: {}, seq: 0 };
    function persist() { if (storage && storage.save) storage.save(st); }
    function audit(entry) { entry.at = clock(); st.audit.unshift(entry); if (st.audit.length > 400) st.audit.length = 400; }

    function person(id) { return roster.find(function (r) { return r.person === id; }) || null; }
    // 会话只认花名册里的登录身份；岗位、城市、范围都从花名册取，不信页面传参
    function sessionOf(s) {
      if (!s || !s.person) return null;
      var r = person(s.person);
      if (!r) return null;
      return { person: r.person, role: r.role, city: r.city, scope: r.scope, name: r.name, channel: s.channel || 'ICA' };
    }
    function latestByLine() {
      var m = new Map();
      st.events.forEach(function (e) { var k = lineOf(e), cur = m.get(k); if (!cur || e.version > cur.version) m.set(k, e); });
      return m;
    }
    function current(sourceSystem, sourceLine, eventType) { return latestByLine().get([sourceSystem, sourceLine, eventType].join('/')) || null; }
    function taskOf(taskId) {
      var t = null; st.events.forEach(function (e) { if (e.eventType === 'task' && e.context.task === taskId && (!t || e.version > t.version)) t = e; });
      return t;
    }

    // 写入网关：岗位权限 → 责任范围 → 任务归属 → 版本条件 → 幂等
    function write(session, event, o) {
      o = o || {};
      var s = sessionOf(session);
      function reject(why) { audit({ kind: 'REJECTED', by: s ? s.person : (session && session.person) || null, role: s ? s.role : null, ref: refOf(event), type: event.eventType, reason: why }); persist(); return { ok: false, result: 'REJECTED', reason: why }; }
      if (!s) return reject('未登录或身份不在花名册');
      if ((WRITE_RIGHTS[s.role] || []).indexOf(event.eventType) < 0) return reject('登录岗位无此写权限（' + s.role + ' 不能写 ' + event.eventType + '）');
      if (event.eventType === 'budgetReceipt' && s.channel !== CONFIG.budgetChannel) return reject('拒绝：非预算来源');
      if (event.context.city !== s.city) return reject('责任范围不符（城市）');
      if (s.scope !== '*' && event.context.community !== s.scope) return reject('责任范围不符（小区）');
      if (s.role === '美顾') {
        var t = taskOf(event.context.task);
        if (!t) return reject('原任务不存在');
        if (t.payload.assignee !== s.person) return reject('非本人任务');
        if (event.eventType === 'delivery' && event.payload.verdict !== 'submitted') return reject('美顾只能提交交付，不能核验');
      }
      if (event.actorPerson !== s.person || event.actorRole !== s.role) return reject('事件署名与登录身份不一致');
      var ref = refOf(event), dup = st.events.find(function (e) { return refOf(e) === ref; });
      if (dup) {
        var a = clone(dup), b = clone(event); a.receivedAt = null; b.receivedAt = null; a.submittedAt = null; b.submittedAt = null;
        if (same(a, b)) { audit({ kind: 'DUPLICATE', by: s.person, role: s.role, ref: ref, type: event.eventType }); persist(); return { ok: true, result: 'DUPLICATE', event: dup }; }
        var c = { key: ref, old: dup.payload.amount !== undefined ? dup.payload.amount : null, incoming: event.payload.amount !== undefined ? event.payload.amount : null, state: '待核', by: s.person, at: clock() };
        st.conflicts.push(c); audit({ kind: 'CONFLICT', by: s.person, role: s.role, ref: ref, type: event.eventType, reason: '同键异值，保留已接收值，转人工复核' }); persist();
        return { ok: false, result: 'CONFLICT', conflict: c };
      }
      // 修订：新版本必须指向当前最新版本（并发按预期版本条件写入）
      var cur = current(event.sourceSystem, event.sourceLine, event.eventType);
      if (event.version > 1 || cur) {
        if (!cur) return reject('修订找不到原行');
        if (event.version !== cur.version + 1 || event.previousRef !== cur.id) return reject('并发：版本已变（当前 v' + cur.version + '）');
      }
      if (o.expectedVersion !== undefined && (cur ? cur.version : 0) !== o.expectedVersion) return reject('并发：版本已变（当前 v' + (cur ? cur.version : 0) + '）');
      var e = clone(event);
      e.receivedAt = clock();
      if (!e.submittedAt) e.submittedAt = e.receivedAt;
      st.events.push(e); st.seq++;
      audit({ kind: 'STORED', by: s.person, role: s.role, ref: ref, type: e.eventType });
      persist();
      return { ok: true, result: 'STORED', event: e };
    }

    function latest(filterFn) {
      var out = []; latestByLine().forEach(function (e) { if (!filterFn || filterFn(e)) out.push(e); }); return out;
    }
    function verifiedLines() {
      var v = {}; latest(function (e) { return e.eventType === 'delivery' && e.payload.orderRef; }).forEach(function (e) { v[e.payload.orderRef] = e.payload.verdict; });
      return v;
    }

    // 四账：目标账 / 事件任务账 / 证据验收账 / 价值预算激励账（按原任务与目标双键追溯）
    function fourBooks(taskId, targetId) {
      var all = latest(function (e) { return e.context.task === taskId && e.context.target === targetId; });
      function by(types) { return all.filter(function (e) { return types.indexOf(e.eventType) >= 0; }); }
      return {
        '目标账': by(['target']),
        '事件任务账': by(['task', 'experience', 'channel', 'delivery']),
        '证据验收账': by(['pos', 'baseline']).concat(all.filter(function (e) { return e.evidence && e.evidence.length; })).filter(function (x, i, a) { return a.indexOf(x) === i; }),
        '价值预算激励账': by(['cost', 'decision', 'budgetReceipt'])
      };
    }

    // 投入 / 漏损 / 可比基准，从财务与运营的最新版本取
    function financeInputs(ctx) {
      var costs = latest(function (e) { return e.eventType === 'cost' && e.context.task === ctx.task; });
      var base = latest(function (e) { return e.eventType === 'baseline' && e.context.task === ctx.task; }).sort(function (a, b) { return a.payload.windowRef < b.payload.windowRef ? -1 : 1; });
      var cost = costs.length ? costs.reduce(function (a, e) { return a === null || e.payload.amount === null ? null : a + e.payload.amount; }, 0) : null;
      var losses = base.map(function (e) { return e.payload.leakage; });
      var loss = losses.length && losses.every(function (l) { return l !== null && l === losses[0]; }) ? losses[0] : null;
      var quality = 'ok';
      var windows = base.map(function (e) {
        if (e.payload.comparison === 'promotion') { quality = '同期促销'; return e.payload.netSales; }
        if (e.payload.comparison === 'stockout') { quality = '期间缺货'; return e.payload.netSales; }
        if (e.payload.comparison === 'unknown' || e.payload.netSales === null) { if (quality === 'ok') quality = '原件缺失'; return null; }
        return e.payload.netSales;
      });
      return { costs: costs, baselines: base, cost: cost, loss: loss, windows: windows, quality: quality };
    }

    // 城市经理第一屏：目标、已投、已核结果、建议及依据
    function cityView(ctx) {
      var pos = projectPOS(st.events);
      var verified = verifiedLines();
      var unverified = pos.lines.filter(function (l) { return l.kind === 'sale' && verified[l.key] !== 'verified'; });
      var fi = financeInputs(ctx);
      var a = assess(pos.areas.matched || 0, fi.cost, fi.loss, fi.windows.length ? fi.windows : [null], fi.quality);
      if (unverified.length) {
        a.missingItems.push({ what: '订单、履约与小区归属核对（' + unverified.length + ' 行未核）', role: '区域销售运营' });
        if (a.notice.indexOf('暂缓追加') !== 0) a.notice = '暂缓追加｜订单、履约与小区归属核对｜区域销售运营';
        else a.notice += '；订单、履约与小区归属核对｜区域销售运营';
      }
      var t = latest(function (e) { return e.eventType === 'target' && e.payload.targetRef === ctx.target; })[0] || null;
      return { pos: pos, finance: fi, assessment: a, target: t, unverified: unverified, conflicts: pos.conflicts.concat(st.conflicts) };
    }

    // 已核证据：运营核过的订单 + 财务核过的投入与基准
    function verifiedEvidence() {
      var ids = [];
      latest().forEach(function (e) { (e.evidence || []).forEach(function (v) { if (v.access === 'read' && v.verifier) ids.push(v.evidenceId); }); });
      return ids;
    }

    // 城市经理签认：只认登录会话 + 有效授权；并发按预期版本
    // 授权只从授权登记表取（按决定引用的 authorityRef），不信页面传参
    function sign(session, decisionLine, at, expectedVersion) {
      var s = sessionOf(session);
      var cur = latest(function (e) { return e.eventType === 'decision' && e.sourceLine === decisionLine; })[0];
      if (!cur) return { ok: false, reason: '经营决定不存在' };
      if (cur.payload.state === 'approved' || (expectedVersion !== undefined && cur.version !== expectedVersion)) { audit({ kind: 'REJECTED', by: s ? s.person : null, ref: refOf(cur), type: 'decision', reason: '并发：只接受一份有效签认' }); persist(); return { ok: false, reason: '并发：只接受一份有效签认', approved: false, released: false }; }
      if (!s || s.role !== '城市经理') { audit({ kind: 'REJECTED', by: s ? s.person : (session && session.person) || null, role: s ? s.role : null, ref: refOf(cur), type: 'decision', reason: '登录岗位无签认权' }); persist(); return { ok: false, reason: '登录岗位无签认权', approved: false, released: false }; }
      var list = typeof grants === 'function' ? grants() : grants;
      var g = list.find(function (x) { return x.id === cur.payload.authorityRef; }) || null;
      var why = signCheck(cur, s, g, at || clock().slice(0, 10), verifiedEvidence());
      if (why !== '模拟经营签认') { audit({ kind: 'REJECTED', by: s ? s.person : (session && session.person) || null, role: s ? s.role : null, ref: refOf(cur), type: 'decision', reason: why }); persist(); return { ok: false, reason: why, approved: false, released: false }; }
      var next = clone(cur);
      next.version = cur.version + 1; next.previousRef = cur.id; next.id = cur.id.replace(/-v\d+$/, '') + '-v' + next.version;
      next.payload.state = 'approved'; next.classification = 'ASSUMPTION'; next.submittedAt = null; next.receivedAt = null;
      var r = write(session, next);
      if (!r.ok) return { ok: false, reason: r.reason };
      audit({ kind: 'SIGNED', by: s.person, role: s.role, ref: refOf(r.event), type: 'decision', reason: '模拟经营签认（不触发授权与支付）' }); persist();
      return { ok: true, reason: '模拟经营签认', approved: true, released: false, event: r.event };
    }

    // 三件分开：经营决定 / 预算授权 / 实际支付
    function moneyTrail(ctx) {
      var d = latest(function (e) { return e.eventType === 'decision' && e.context.task === ctx.task; });
      var rc = latest(function (e) { return e.eventType === 'budgetReceipt' && e.context.task === ctx.task; });
      var released = rc.reduce(function (a, e) { return a + (e.payload.released || 0); }, 0);
      var paid = rc.filter(function (e) { return e.payload.paymentRef; });
      return {
        decision: d,
        authorization: rc.length ? rc : null,
        authorizationState: rc.length ? '已收预算回执（模拟）' : '待回执：模拟经营决定不触发预算授权（Budget Machine 实际回传 UNKNOWN）',
        payment: paid.length ? paid : null,
        paymentState: paid.length ? '已登记支付引用（模拟）' : '无：未发生实际支付',
        released: released
      };
    }

    // 旧行缺字段可读，标待补
    function legacyView(e) {
      var miss = CTX_KEYS.filter(function (k) { return (k === 'task' || k === 'target') && !e.context[k]; });
      return { id: e.id, missing: miss, state: miss.length ? '待补：' + miss.join('、') : '完整' };
    }

    return {
      state: st, write: write, sign: sign, latest: latest, current: current, taskOf: taskOf,
      projectPOS: function () { return projectPOS(st.events); },
      cityView: cityView, financeInputs: financeInputs, fourBooks: fourBooks, moneyTrail: moneyTrail,
      verifiedEvidence: verifiedEvidence, verifiedLines: verifiedLines, legacyView: legacyView, sessionOf: sessionOf,
      setActivity: function (ref, data) { st.activities[ref] = data; persist(); },
      activity: function (ref) { return st.activities[ref] || null; },
      reset: function () { st.events = []; st.conflicts = []; st.audit = []; st.activities = {}; st.seq = 0; persist(); },
      persist: persist
    };
  }

  return {
    CONFIG: CONFIG, ROLES: ROLES, WRITE_RIGHTS: WRITE_RIGHTS,
    makeEvent: makeEvent, projectPOS: projectPOS, assess: assess, signCheck: signCheck,
    createLedger: createLedger, refOf: refOf, nowIso: nowIso, clone: clone
  };
});
