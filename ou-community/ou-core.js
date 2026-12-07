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
    BA: '美顾', CH: '渠道负责人', OPS: '区域销售运营', FIN: '财务', CM: '城市经理', BUDGET: '预算端', TGT: '目标维护岗',
    EL: '消体负责人', AUTHZ: '业务授权管理岗'
  };

  // 岗位可写的事件类型（写入网关按登录岗位校验）
  // storeStep / staffing 及 cost 的人工字段为 v1.2 候选差量（见 contract/v1.2-candidate/）
  var WRITE_RIGHTS = {
    '美顾': ['experience', 'delivery', 'storeStep', 'recall', 'onsiteSale'],
    '渠道负责人': ['channel', 'storeStep', 'attribution'],
    '区域销售运营': ['pos', 'delivery', 'baseline', 'storeStep', 'staffing', 'recall', 'attribution'],
    // v1.3 候选：消体负责人（本场唯一 A）与业务授权管理岗（沙箱模拟授权登记）
    '消体负责人': ['activity', 'delivery', 'experience', 'recall', 'attribution', 'onsiteSale'],
    '业务授权管理岗': ['saleApproval'],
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
      if (p.kind === 'sale') {
        if (!sales.has(k)) sales.set(k, r);
        else if (sales.get(k).payload.amount !== p.amount) diff(k, sales.get(k).payload.amount, p.amount);
        else if (sales.get(k).payload.areaStatus !== p.areaStatus || sales.get(k).context.community !== r.context.community) conflicts.push({ key: k, old: sales.get(k).context.community || sales.get(k).payload.areaStatus, incoming: r.context.community || p.areaStatus, state: '待核', kind: '归属冲突' });
      }
    });
    received.forEach(function (r) {
      var p = r.payload;
      if (p.kind === 'fulfil' && sales.has(p.tradeLineKey) && sales.get(p.tradeLineKey).payload.amount !== p.amount) diff(p.tradeLineKey, sales.get(p.tradeLineKey).payload.amount, p.amount);
    });
    var periods = {}, nodes = {};
    function post(day, area, amount, period, node, community) {
      days[day] = (days[day] || 0) + amount; areas[area] = (areas[area] || 0) + amount;
      var b = periods[period] || (periods[period] = { days: {}, areas: {}, city: 0 });
      b.days[day] = (b.days[day] || 0) + amount; b.areas[area] = (b.areas[area] || 0) + amount; b.city += amount;
      var n = nodes[node] || (nodes[node] = { city: 0, communities: {} });
      n.city += amount; var ck = community || '待归属'; n.communities[ck] = (n.communities[ck] || 0) + amount;
    }
    var refunded = new Map(), lines = [];
    sales.forEach(function (r) { post(r.payload.effectiveDay, r.payload.areaStatus, r.payload.amount, r.context.period, r.payload.fulfilNode, r.context.community); lines.push({ key: r.payload.tradeLineKey, kind: 'sale', amount: r.payload.amount, day: r.payload.effectiveDay, period: r.context.period, area: r.payload.areaStatus, community: r.context.community, channel: r.payload.saleChannel, node: r.payload.fulfilNode, source: refOf(r) }); });
    returns.forEach(function (r) {
      var p = r.payload, orig = sales.get(p.originalLine), sum = (refunded.get(p.originalLine) || 0) + p.amount;
      if (!orig || sum > orig.payload.amount) { diff(p.originalLine, orig ? orig.payload.amount : null, p.amount); return; }
      // 退款按实际退款期冲减（退款行自己的有效日与档期），归属沿用原成交行，并指回原成交键
      refunded.set(p.originalLine, sum); post(p.effectiveDay, orig.payload.areaStatus, -p.amount, r.context.period, orig.payload.fulfilNode, orig.context.community);
      lines.push({ key: p.tradeLineKey, kind: 'refund', amount: -p.amount, day: p.effectiveDay, period: r.context.period, originalPeriod: orig.context.period, originalDay: orig.payload.effectiveDay, area: orig.payload.areaStatus, community: orig.context.community, channel: p.saleChannel, node: p.fulfilNode, original: p.originalLine, source: refOf(r) });
    });
    var fulfils = [];
    received.forEach(function (r) { if (r.payload.kind === 'fulfil') fulfils.push({ key: r.payload.tradeLineKey, amount: r.payload.amount, node: r.payload.fulfilNode, countedWith: sales.has(r.payload.tradeLineKey) ? r.payload.tradeLineKey : null, source: refOf(r) }); });
    var city = Object.keys(days).reduce(function (a, d) { return a + days[d]; }, 0);
    return { days: days, areas: areas, city: city, conflicts: conflicts, lines: lines, fulfils: fulfils, periods: periods, nodes: nodes };
  }

  // ── 评估（与交接包 03 的 assess() 同一语义；缺件带责任岗位）───────────
  var SHARE_LABEL = { confirmed: '已归属', withdrawn: '归属依据已撤，待核', mismatch: '依据与门店／期间不符，待核', noWindow: '依据缺期间，待核', unknown: '金额待核', legacy: '历史申报／待核（旧沙箱分摊行，无归属依据）' };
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

  // ── 系统建议对应的动作；决定草稿的一致性（主管另选须写本人理由）──────────
  var ACTION_LABEL = { repeat: '同规模再试', adjust: '调整', stop: '停止', wait: '先补证' };
  var ADOPT_PREFIX = '采纳系统建议：';
  function suggestedAction(notice) {
    if (!notice) return null;
    if (notice.indexOf('同规模再试') === 0) return 'repeat';
    if (notice.indexOf('停止') === 0) return 'stop';
    if (notice.indexOf('暂缓追加') === 0) return 'wait';
    return null;
  }
  function adoptionReason(notice) { return ADOPT_PREFIX + notice; }
  function checkDecisionDraft(action, reason, notice) {
    var sug = suggestedAction(notice), r = String(reason || '').trim();
    if (!ACTION_LABEL[action]) return '动作无效';
    if (action === sug) return r && r.indexOf(ADOPT_PREFIX) === 0 && r !== adoptionReason(notice) ? '采纳建议的理由与当前建议不一致，请重新带出' : null;
    if (!r) return '另选「' + ACTION_LABEL[action] + '」须写本人理由';
    if (r.indexOf(ADOPT_PREFIX) === 0) return '另选「' + ACTION_LABEL[action] + '」不能沿用系统建议的理由，请写本人理由';
    return null;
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
    if (!st.snapshots) st.snapshots = {};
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
    // 一条原任务可有多条派工行（多人交付）；taskOf 取主派工行（最早的那条），assigneesOf 列全部执行人
    function tasksOf(taskId) {
      var out = []; latestByLine().forEach(function (e) { if (e.eventType === 'task' && e.context.task === taskId) out.push(e); });
      return out.sort(function (a, b) { return st.events.indexOf(a) - st.events.indexOf(b); });
    }
    function taskOf(taskId) { return tasksOf(taskId)[0] || null; }
    function assigneesOf(taskId) { return tasksOf(taskId).map(function (t) { return t.payload.assignee; }).filter(Boolean); }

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
      var why13 = gate13(s, event);
      if (why13) return reject(why13);
      if (s.role === '美顾') {
        var t = taskOf(event.context.task);
        if (!t) return reject('原任务不存在');
        if (assigneesOf(event.context.task).indexOf(s.person) < 0) return reject('非本人任务');
        if (event.eventType === 'delivery' && event.payload.verdict !== 'submitted') return reject('美顾只能提交交付，不能核验');
        if (event.eventType === 'storeStep' && event.payload.step !== 'inventory') return reject('美顾只能记录库存观察');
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
      if (event.eventType === 'cost') { var whyAlloc = allocationWriteCheck(event); if (whyAlloc) return reject(whyAlloc); }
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
    // 订单核对只认区域销售运营的核对行（VER-<交易键>）
    function verifiedLines() {
      var v = {}; latest(function (e) { return e.eventType === 'delivery' && e.payload.orderRef && e.actorRole === '区域销售运营' && e.sourceLine.indexOf('VER-') === 0; }).forEach(function (e) { v[e.payload.orderRef] = e.payload.verdict; });
      return v;
    }
    // 多人交付：每人一条提交、一条核验，分别看；销售仍由 POS 投影只汇总一次
    function deliveryView(taskId) {
      var out = {};
      assigneesOf(taskId).forEach(function (p) { out[p] = { person: p, submitted: null, verdict: '未提交' }; });
      latest(function (e) { return e.eventType === 'delivery' && e.context.task === taskId; }).forEach(function (e) {
        var p = e.payload.personRef; if (!out[p]) return;
        if (e.actorPerson === p && e.payload.verdict === 'submitted') { out[p].submitted = e.receivedAt; if (out[p].verdict === '未提交') out[p].verdict = 'submitted'; }
        if (e.actorRole === '区域销售运营' && e.sourceLine.indexOf('VERP-') === 0) out[p].verdict = e.payload.verdict;
      });
      return Object.keys(out).map(function (k) { return out[k]; });
    }
    // 目标按查看时点取有效版本：只认已批准、且 effectiveAt 不晚于查看时点的版本；可回放旧值
    function targetAsOf(targetRef, at) {
      var all = st.events.filter(function (e) { return e.eventType === 'target' && e.payload.targetRef === targetRef; });
      var T = function (x) { return Date.parse(x); }, now = T(at);  // 按绝对时刻比较（各行时区偏移可能不同）
      var eff = all.filter(function (e) { return e.payload.approvalRef && e.payload.effectiveAt && T(e.payload.effectiveAt) <= now; })
        .sort(function (a, b) { return T(b.payload.effectiveAt) - T(a.payload.effectiveAt) || b.version - a.version; });
      var pending = all.filter(function (e) { return e.payload.effectiveAt && T(e.payload.effectiveAt) > now; });
      return { effective: eff[0] || null, pending: pending, versions: all };
    }
    // 共享费用分摊（v0.2 签发口径）：原费用只计一次；子份额只作归属，不再派生第二份计数。
    // 每条份额分别判定（只有 confirmed 计入已核归属）：
    //   confirmed  金额已知，且有效归属依据：已核、对象＝受益门店、期间＝份额档期
    //   withdrawn  曾有依据、当前版本已撤 → 待核（金额退回待归属），旧证据可追溯
    //   mismatch   带了依据，但对象不是该门店或期间不符（默认节点不能自动成为受益对象）→ 待核
    //   noWindow   依据缺期间 → 待核
    //   unknown    份额金额未知 → 金额待核
    //   legacy     旧沙箱分摊行（从未带依据）→ 历史申报／待核；旧口径可另查（allocationView(line, { basis: 'legacy' })）
    // 已核归属＋待归属余额＝原费用。「已提交份额证据齐」与「原费用已分完」分开给出。
    function basisCheck(e) {
      var ref = e.payload.beneficiaryRef || e.context.node || null, ok = [], noWin = false;
      (e.evidence || []).forEach(function (v) {
        if (!(v.access === 'read' && v.verifier && ref && v.objectId === ref)) return;
        if (!v.window) { noWin = true; return; }
        if (v.window === e.context.period) ok.push(v);
      });
      return { ok: ok, noWindow: noWin && !ok.length };
    }
    function shareState(e) {
      var b = basisCheck(e), basis = b.ok;
      var hist = st.events.filter(function (x) { return x.eventType === 'cost' && x.sourceSystem === e.sourceSystem && x.sourceLine === e.sourceLine; })
        .sort(function (a, b2) { return a.version - b2.version; });
      var everHad = hist.some(function (x) { return (x.evidence || []).length > 0; });
      var prevBasis = []; hist.forEach(function (x) { if (x !== e) (x.evidence || []).forEach(function (v) { prevBasis.push(v.evidenceId); }); });
      var amount = e.payload.amount === undefined ? null : e.payload.amount;
      var state = amount === null ? 'unknown' : basis.length ? 'confirmed' : b.noWindow ? 'noWindow' : (e.evidence || []).length ? 'mismatch' : everHad ? 'withdrawn' : 'legacy';
      return {
        line: e.payload.costLine, version: e.version, beneficiaryRef: basis.length ? (e.payload.beneficiaryRef || e.context.node) : null,
        node: e.context.node || null, community: e.context.community || null, period: e.context.period || null, channel: e.context.channel || null,
        category: e.payload.category || null, purpose: e.payload.purpose || null, payerRef: e.payload.payerRef || null, amount: amount,
        state: state, label: SHARE_LABEL[state],
        basis: basis.map(function (v) { return v.evidenceId; }), previousBasis: prevBasis,
        revisionReason: e.payload.revisionReason || (e.version > 1 ? '未填（待补更正原因）' : null),
        versions: hist.map(function (x) { return { version: x.version, id: x.id, amount: x.payload.amount, evidence: (x.evidence || []).map(function (v) { return v.evidenceId; }) }; })
      };
    }
    function allocationView(costLine, opt) {
      opt = opt || {};
      var orig = latest(function (e) { return e.eventType === 'cost' && e.payload.costLine === costLine && !e.payload.allocationRef; })[0] || null;
      var parts = latest(function (e) { return e.eventType === 'cost' && e.payload.allocationRef === costLine; });
      var shares = parts.map(shareState);
      var legacyBasis = opt.basis === 'legacy';
      var by = {}, byB = {}, sum = 0, claimed = 0, pending = [], legacy = {};
      shares.forEach(function (s) {
        if (s.amount !== null) claimed += s.amount;
        if (s.state === 'legacy') legacy[s.community || '未指定'] = (legacy[s.community || '未指定'] || 0) + s.amount;
        var counts = s.state === 'confirmed' || (legacyBasis && s.state === 'legacy');
        if (counts) {
          var k = s.community || '未指定'; by[k] = (by[k] || 0) + s.amount; sum += s.amount;
          if (s.state === 'confirmed') byB[s.beneficiaryRef] = (byB[s.beneficiaryRef] || 0) + s.amount;
        } else pending.push(s);
      });
      var total = orig ? orig.payload.amount : null;
      if (total === undefined) total = null;
      var over = total !== null && claimed > total;
      // 已载入的超分摊异常：展示异常，不把任何份额算入各店
      if (over) { by = {}; byB = {}; sum = 0; pending = shares.slice(); }
      var rest = total === null ? null : total - sum;
      var evidenceComplete = shares.length > 0 && shares.every(function (s) { return s.state === 'confirmed'; });
      var fullyAllocated = total !== null && !over && rest === 0;
      return {
        basis: legacyBasis ? '旧口径（历史申报份额按原沙箱读法计入；证据未核）' : '当前经营口径（只计有效归属依据）',
        original: orig, total: total, allocated: by, allocatedSum: sum, unallocated: rest,
        byBeneficiary: byB, shares: shares, pending: pending, legacyDeclared: legacy, claimedKnownSum: claimed,
        evidenceComplete: evidenceComplete, fullyAllocated: fullyAllocated,
        attributionComplete: total !== null && !over && evidenceComplete && fullyAllocated,
        balanced: total !== null && !over && rest >= 0 && sum + rest === total,
        state: total === null ? '原费用缺失，待核' : over ? '超分摊，待核' : pending.length ? '平衡（含待核份额）' : '平衡'
      };
    }
    // 本档投入读取视图（v0.2）：活动、周边店、区域用同一组数，避免各屏各算。
    // 区域总额＝本范围原费用（份额行不再计数）；已归属只取有效依据的份额与本场物料凭证；
    // 原费用的默认门店（context.node）不会被当成该店投入。
    var PURPOSES = ['进货', '陈列', '动销'];
    function investmentView(ctx) {
      var fi = financeInputs(ctx), src = { brand: 0, trade: 0, shopper: 0 }, srcUnknown = [], total = 0, items = [];
      fi.costs.forEach(function (e) {
        var c = e.payload.category, a = e.payload.amount;
        if (a === null || a === undefined) { srcUnknown.push(e.payload.costLine); total = null; return; }
        if (src[c] === undefined) src[c] = 0;
        src[c] += a; if (total !== null) total += a;
      });
      fi.costs.filter(function (e) { return !e.payload.allocationRef; }).forEach(function (o) {
        var v = allocationView(o.payload.costLine), over = v.state === '超分摊，待核';
        v.shares.forEach(function (s) {
          var retailer = s.payerRef === '零售商';
          items.push({ kind: 'share', targetType: 'node', targetRef: s.node, channel: s.channel, purpose: PURPOSES.indexOf(s.purpose) >= 0 ? s.purpose : null,
            category: s.category || o.payload.category, amount: s.amount, line: s.line, parentLine: o.payload.costLine, version: s.version,
            basis: s.basis, previousBasis: s.previousBasis, revisionReason: s.revisionReason,
            counted: !over && !retailer && s.state === 'confirmed',
            state: over ? '超分摊异常，待核' : retailer ? '零售商付款，不计公司投入' : s.label });
        });
      });
      fi.costs.forEach(function (row) {
        (row.evidence || []).forEach(function (v) {
          if (v.evidenceId.indexOf('SIM-MAT-') !== 0) return;
          var extra = row.payload.costLine === v.evidenceId, doc = st.snapshots[v.evidenceId] || null;
          var amt = extra ? row.payload.amount : (doc && doc.proof && Number.isSafeInteger(doc.proof.amountFen) ? doc.proof.amountFen / 100 : null);
          var ok = v.access === 'read' && !!v.verifier && v.window === ctx.period && amt !== null;
          items.push({ kind: 'material', targetType: 'activity', targetRef: v.objectId, channel: null, purpose: '动销', category: row.payload.category,
            amount: amt, line: v.evidenceId, parentLine: row.payload.costLine, treatment: extra ? '另行发生（独立费用原件）' : '已含在原 ' + row.payload.costLine,
            basis: [v.evidenceId], counted: ok, state: ok ? '已归属' : '待核' });
        });
      });
      var assigned = items.reduce(function (a, x) { return a + (x.counted ? x.amount : 0); }, 0);
      return {
        ctx: { city: ctx.city, community: ctx.community, sku: ctx.sku, period: ctx.period, task: ctx.task },
        total: total, knownSubtotal: Object.keys(src).reduce(function (a, k) { return a + src[k]; }, 0), bySource: src, sourceUnknown: srcUnknown,
        assigned: assigned, pending: total === null ? null : total - assigned, items: items,
        legacyShares: fi.legacyShares,
        forTarget: function (type, ref, channel) {
          var mine = items.filter(function (x) {
            if (x.targetType !== type || x.targetRef !== ref) return false;
            if (type !== 'node') return true;
            return x.channel === channel || (!x.channel && channel === '线下');  // 未注明渠道的门店份额只算到店（线下）
          });
          var groups = {}; PURPOSES.concat(['用途待核']).forEach(function (p) { groups[p] = []; });
          mine.forEach(function (x) { groups[x.purpose || '用途待核'].push(x); });
          return { items: mine, groups: groups, counted: mine.reduce(function (a, x) { return a + (x.counted ? x.amount : 0); }, 0), pending: mine.filter(function (x) { return !x.counted; }) };
        }
      };
    }
    // 写入检查（份额与原费用修订都走）：已知份额合计不得超过原费用；超出则退回写入方，原费用与上一有效份额不变
    function allocationWriteCheck(ev) {
      var p = ev.payload || {};
      if (p.allocationRef) {
        var parent = latest(function (e) { return e.eventType === 'cost' && e.payload.costLine === p.allocationRef && !e.payload.allocationRef; })[0];
        if (!parent || parent.payload.amount === null || parent.payload.amount === undefined || p.amount === null || p.amount === undefined) return null;
        var others = latest(function (e) { return e.eventType === 'cost' && e.payload.allocationRef === p.allocationRef && !(e.sourceSystem === ev.sourceSystem && e.sourceLine === ev.sourceLine); })
          .reduce(function (a, e) { return a + (e.payload.amount === null || e.payload.amount === undefined ? 0 : e.payload.amount); }, 0);
        if (others + p.amount > parent.payload.amount) return '超分摊：' + p.allocationRef + ' 原费用 ' + parent.payload.amount + '，其他份额 ' + others + '，本份额 ' + p.amount + '；退回写入方，原费用与上一有效份额不变';
      } else if (p.costLine && p.amount !== null && p.amount !== undefined) {
        var shares = latest(function (e) { return e.eventType === 'cost' && e.payload.allocationRef === p.costLine; })
          .reduce(function (a, e) { return a + (e.payload.amount === null || e.payload.amount === undefined ? 0 : e.payload.amount); }, 0);
        if (shares > p.amount) return '超分摊：' + p.costLine + ' 改为 ' + p.amount + ' 低于已提交份额合计 ' + shares + '；退回写入方，原费用与上一有效份额不变';
      }
      return null;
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
      var inScope = latest(function (e) { return e.eventType === 'cost' && e.context.task === ctx.task && e.context.period === ctx.period && e.context.community === ctx.community; });
      // v0.2：原费用只进汇总一次。份额行的原费用本身已在同一范围内计入时，份额只作归属、不再计数；
      // 原费用不在本范围（跨小区共享、旧沙箱样例）时，本范围仍只计分到的份额（原人工核算口径）。
      var origInScope = {}; inScope.forEach(function (e) { if (!e.payload.allocationRef) origInScope[e.payload.costLine] = true; });
      var shareRows = inScope.filter(function (e) { return e.payload.allocationRef && origInScope[e.payload.allocationRef]; });
      var costs = inScope.filter(function (e) { return shareRows.indexOf(e) < 0; });
      var base = latest(function (e) { return e.eventType === 'baseline' && e.context.task === ctx.task && e.context.period === ctx.period; }).sort(function (a, b) { return a.payload.windowRef < b.payload.windowRef ? -1 : 1; });
      var laborPending = [];
      var cost = costs.length ? costs.reduce(function (a, e) {
        var t = e.payload.laborTreatment;
        if (t !== undefined) {  // 人工行：已包含不另计；另行发生须有已核凭证；其余待核
          var ok = (e.evidence || []).some(function (v) { return v.access === 'read' && v.verifier; });
          if (t === 'separate' && ok && e.payload.amount !== null) return a === null ? null : a + e.payload.amount;
          if (t !== 'included') laborPending.push({ what: '人工费用 ' + e.payload.costLine + ' 是否计入（凭证待核）', role: '财务核验岗', line: e.payload.costLine, amount: e.payload.amount });
          return a;
        }
        return a === null || e.payload.amount === null ? null : a + e.payload.amount;
      }, 0) : null;
      var losses = base.map(function (e) { return e.payload.leakage; });
      var loss = losses.length && losses.every(function (l) { return l !== null && l === losses[0]; }) ? losses[0] : null;
      var quality = 'ok';
      var windows = base.map(function (e) {
        if (e.payload.comparison === 'promotion') { quality = '同期促销'; return e.payload.netSales; }
        if (e.payload.comparison === 'stockout') { quality = '期间缺货'; return e.payload.netSales; }
        if (e.payload.comparison === 'unknown' || e.payload.netSales === null) { if (quality === 'ok') quality = '原件缺失'; return null; }
        return e.payload.netSales;
      });
      // 原费用不在本范围、本范围只计份额的行：若为历史申报（无归属依据），标出口径与证据状态
      var legacyShares = costs.filter(function (e) { return e.payload.allocationRef && shareState(e).state === 'legacy'; }).map(function (e) { return { line: e.payload.costLine, amount: e.payload.amount, note: '旧口径计入：历史申报份额，归属证据待核' }; });
      return { costs: costs, shareRows: shareRows, legacyShares: legacyShares, baselines: base, cost: cost, loss: loss, windows: windows, quality: quality, laborPending: laborPending };
    }

    // 城市经理第一屏：目标、已投、已核结果、建议及依据
    function cityView(ctx) {
      var all = projectPOS(st.events), per = all.periods[ctx.period] || { days: {}, areas: {}, city: 0 };
      var pos = { days: per.days, areas: per.areas, city: per.city, lines: all.lines.filter(function (l) { return l.period === ctx.period; }), otherPeriods: all.lines.filter(function (l) { return l.period !== ctx.period; }), fulfils: all.fulfils, nodes: all.nodes, conflicts: all.conflicts };
      var verified = verifiedLines();
      var unverified = pos.lines.filter(function (l) { return l.kind === 'sale' && verified[l.key] !== 'verified'; });
      var fi = financeInputs(ctx);
      var a = assess(pos.areas.matched || 0, fi.cost, fi.loss, fi.windows.length ? fi.windows : [null], fi.quality);
      fi.laborPending.forEach(function (m) { a.missingItems.push(m); });
      if (unverified.length) {
        a.missingItems.push({ what: '订单、履约与小区归属核对（' + unverified.length + ' 行未核）', role: '区域销售运营' });
        if (a.notice.indexOf('暂缓追加') !== 0) a.notice = '暂缓追加｜订单、履约与小区归属核对｜区域销售运营';
        else a.notice += '；订单、履约与小区归属核对｜区域销售运营';
      }
      var tv = targetAsOf(ctx.target, ctx.at || clock());
      a.suggestedAction = suggestedAction(a.notice);
      return { pos: pos, finance: fi, assessment: a, target: tv.effective, targetPending: tv.pending, unverified: unverified, conflicts: pos.conflicts.concat(st.conflicts) };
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

    // ── 门店链：下单 → 到货 → 库存观察 → 上架陈列 → 补货，挂回同一门店×SKU×档期 ──
    // 进货与库存数量不计为消费者净销；净销只从 POS 原行来
    var STEPS = ['order', 'arrival', 'inventory', 'shelf', 'replenish'];
    var STEP_LABEL = { order: '下单', arrival: '到货', inventory: '库存观察', shelf: '上架陈列', replenish: '补货' };
    function isVerified(e) { return (e.evidence || []).some(function (v) { return v.access === 'read' && v.verifier && v.ownerRole === '区域销售运营'; }); }
    function storeChain(ctx) {
      var rows = latest(function (e) { return e.eventType === 'storeStep' && e.context.node === ctx.node && e.context.sku === ctx.sku && e.context.period === ctx.period; })
        .sort(function (a, b) { return Date.parse(a.observedAt || a.receivedAt) - Date.parse(b.observedAt || b.receivedAt); });
      var by = {}; STEPS.forEach(function (k) { by[k] = rows.filter(function (e) { return e.payload.step === k; }); });
      function stepState(k) { var r = by[k]; if (!r.length) return { state: 'none', label: '无记录' }; var last = r[r.length - 1]; return { state: isVerified(last) ? 'verified' : 'claimed', label: isVerified(last) ? '已核' : '待核', last: last }; }
      var steps = {}; STEPS.forEach(function (k) { steps[k] = stepState(k); });
      var inv = steps.inventory.last, shelf = steps.shelf.last;
      var shelfAfterInv = shelf && (!inv || Date.parse(shelf.observedAt) >= Date.parse(inv.observedAt));
      var where = shelfAfterInv ? 'shelf' : inv ? inv.payload.location : null;
      var next;
      if (steps.order.state === 'none') next = { what: '下单', role: '渠道负责人' };
      else if (steps.arrival.state === 'none') next = { what: '补到货凭证（实际到货待核）', role: '渠道负责人' };
      else if (steps.arrival.state === 'claimed') next = { what: '核实到货', role: '区域销售运营' };
      else if (!where) next = { what: '库存观察（货在后仓还是货架）', role: '美顾' };
      else if (where === 'backroom') next = { what: '上架（货在后仓、货架缺货）', role: '渠道负责人' };
      else if (where === 'none') next = { what: '补货', role: '渠道负责人' };
      else if (steps.shelf.state === 'claimed') next = { what: '核实上架凭证', role: '区域销售运营' };
      else next = { what: '维持陈列，看动销', role: '美顾' };
      var reached = null; STEPS.forEach(function (k) { if (steps[k].state === 'verified') reached = k; });
      var pos = projectPOS(st.events);
      var posLines = pos.lines.filter(function (l) { return l.node === ctx.node && l.period === ctx.period; });
      return { steps: steps, rows: rows, where: where, next: next, verifiedUpTo: reached, posLines: posLines.map(function (l) { return l.key; }), posNet: posLines.reduce(function (a, l) { return a + l.amount; }, 0),
        quantities: { ordered: by.order.reduce(function (a, e) { return a + (e.payload.quantity || 0); }, 0), arrived: by.arrival.reduce(function (a, e) { return a + (e.payload.quantity || 0); }, 0) } };
    }

    // ── 实际用人：员工数、人次、工时（同人同时段只计一次）与本人交付 ──
    function staffView(taskId) {
      var rows = latest(function (e) { return e.eventType === 'staffing' && e.context.task === taskId; })
        .sort(function (a, b) { return Date.parse(a.payload.start) - Date.parse(b.payload.start) || st.events.indexOf(a) - st.events.indexOf(b); });
      var per = {}, overlaps = [], pending = [];
      rows.forEach(function (e) {
        var p = e.payload, s0 = Date.parse(p.start), e0 = p.end ? Date.parse(p.end) : null;
        var me = per[p.personRef] || (per[p.personRef] = { person: p.personRef, shifts: [], hours: 0, hoursKnown: true });
        var clash = me.shifts.find(function (x) { return x.end !== null && e0 !== null ? s0 < x.end && e0 > x.start : x.start === s0; });
        if (clash) { overlaps.push({ person: p.personRef, shift: p.shiftRef, overlapsWith: clash.ref, state: '待核：同一工作时段重复' }); return; }
        me.shifts.push({ ref: p.shiftRef, start: s0, end: e0, activity: p.activityRef });
        if (e0 === null) { me.hoursKnown = false; pending.push({ what: p.personRef + ' 班次 ' + p.shiftRef + ' 缺离店时间（工时）', role: '区域销售运营' }); }
        else me.hours += (e0 - s0) / 3600000;
      });
      var people = Object.keys(per).map(function (k) { return per[k]; });
      var dv = deliveryView(taskId);
      people.forEach(function (x) { var d = dv.find(function (y) { return y.person === x.person; }); x.delivery = d ? d.verdict : '无交付记录'; x.hours = Math.round(x.hours * 100) / 100; });
      return { employees: people.length, visits: people.reduce(function (a, x) { return a + x.shifts.length; }, 0),
        hours: people.every(function (x) { return x.hoursKnown; }) ? Math.round(people.reduce(function (a, x) { return a + x.hours; }, 0) * 100) / 100 : null,
        knownHours: Math.round(people.reduce(function (a, x) { return a + x.hours; }, 0) * 100) / 100, people: people, overlaps: overlaps, pending: pending };
    }

    // ── 人力成本：已包含（只展示人数工时）／另行发生（须有已核凭证才计入，只计一次）／待核 ──
    function laborView(ctx) {
      var rows = latest(function (e) { return e.eventType === 'cost' && e.payload.laborTreatment !== undefined && e.context.task === ctx.task && e.context.period === ctx.period && e.context.community === ctx.community; });
      return rows.map(function (e) {
        var t = e.payload.laborTreatment, ok = (e.evidence || []).some(function (v) { return v.access === 'read' && v.verifier; });
        var counted = t === 'separate' && ok && e.payload.amount !== null ? e.payload.amount : 0;
        var state = t === 'included' ? '已包含（' + (e.payload.includedIn || '外包费') + '）' : t === 'separate' ? (ok && e.payload.amount !== null ? '另行发生（已核）' : '另行发生（凭证待核）') : '待核';
        var history = st.events.filter(function (x) { return x.eventType === 'cost' && x.sourceLine === e.sourceLine; }).sort(function (a, b) { return a.version - b.version; })
          .map(function (x) { return { version: x.version, treatment: x.payload.laborTreatment, amount: x.payload.amount, reason: x.payload.revisionReason || null }; });
        return { line: e.payload.costLine, treatment: t, state: state, counted: counted, amount: e.payload.amount, history: history, pending: counted === 0 && t !== 'included' };
      });
    }

    // ── 统一投资建议：首屏、候选卡、决定表单与决定快照都引用这一个结果 ──
    // 只有「可能改变保本判断」的待核项才把建议改为暂缓追加；其余待核项列出岗位，但不改建议。
    function classify(gains) { return Math.min.apply(null, gains) > 0 ? '同规模再试' : Math.max.apply(null, gains) < 0 ? '停止原配置' : '暂缓追加｜跨线或保本'; }
    function investmentAdvice(ctx) {
      var cv = cityView(ctx), a = cv.assessment, fi = cv.finance, ch = storeChain(ctx), sv = staffView(ctx.task), lv = laborView(ctx);
      var bridge = CONFIG.grossBridge * CONFIG.contributionShare, matched = cv.pos.areas.matched || 0;
      var items = [];
      // 1) 贡献口径的缺件（投入、漏损、可比基准、未核订单）：无法算或可能改变结论
      a.missingItems.forEach(function (m) { if (m.what.indexOf('人工费用') !== 0) items.push({ what: m.what, role: m.role, material: true, effect: '缺此原件无法确定保本判断' }); });
      // 2) 人工费用凭证待核：计入与不计入两种结果若不同，即为实质待核
      fi.laborPending.forEach(function (m) {
        var material = true, effect = '金额未知，可能改变保本判断';
        if (m.amount !== null && m.amount !== undefined && fi.cost !== null && fi.loss !== null && fi.windows.every(function (w) { return w !== null; }) && a.missingItems.filter(function (x) { return x.what.indexOf('人工费用') !== 0; }).length === 0) {
          var g0 = fi.windows.map(function (w) { return (matched - w - fi.loss) * bridge - fi.cost; });
          var g1 = fi.windows.map(function (w) { return (matched - w - fi.loss) * bridge - fi.cost - m.amount; });
          var c0 = classify(g0), c1 = classify(g1);
          material = c0 !== c1;
          effect = material ? '不计入时为「' + c0 + '」，计入 ¥' + m.amount + ' 后为「' + c1 + '」' : '计入与否结论相同（' + c0 + '）';
        }
        items.push({ what: m.what, role: m.role, material: material, effect: effect });
      });
      // 3) 门店：已有门店记录但未核实到上架时，本档净销可能受缺货影响
      if (ch.rows.length && ch.next.what.indexOf('维持陈列') !== 0) items.push({ what: '门店未核实到上架：' + ch.next.what, role: ch.next.role, material: true, effect: '本档净销可能受缺货影响' });
      // 4) 人员：重叠班次、缺工时——人工按凭证计时不改变费用
      var laborByVoucher = lv.length && lv.every(function (x) { return x.treatment === 'included' || (x.treatment === 'separate' && !x.pending); });
      // 人工按凭证金额计（不按工时），重叠班次只影响人次与工时，不改变建议
      sv.overlaps.forEach(function (o) { items.push({ what: o.person + ' 班次 ' + o.shift + ' 与 ' + o.overlapsWith + ' 时段重叠', role: '区域销售运营', material: false, effect: laborByVoucher ? '不改变费用：人工按已核凭证计' : lv.length ? '不改变费用：人工按凭证金额计（凭证待核另列）' : '只影响人次与工时' }); });
      sv.pending.forEach(function (x) { items.push({ what: x.what, role: x.role, material: false, effect: '只影响工时' }); });
      var blocking = items.filter(function (x) { return x.material; });
      var notice = a.notice;
      if (blocking.length) {
        var extra = blocking.filter(function (x) { return notice.indexOf(x.what) < 0; }).map(function (x) { return x.what + '｜' + x.role; });
        notice = notice.indexOf('暂缓追加') === 0 ? notice + (extra.length ? '；' + extra.join('；') : '') : '暂缓追加｜' + extra.join('；');
      }
      return { notice: notice, action: suggestedAction(notice), gain: a.gain, line: a.line, double: a.double,
        basis: { matched: matched, other: cv.pos.areas.other || 0, pending: cv.pos.areas.pending || 0, city: cv.pos.city, cost: fi.cost, loss: fi.loss, windows: fi.windows, verifiedEvidence: verifiedEvidence().filter(function (x, i, arr) { return arr.indexOf(x) === i; }) },
        items: items, blocking: blocking, store: ch, staff: sv, labor: lv, target: cv.target, targetPending: cv.targetPending, unverified: cv.unverified };
    }
    function nextCandidate(ctx) { var v = investmentAdvice(ctx); return Object.assign({ text: v.notice }, v); }

    // ════ v1.3 候选：消体负责人一场 ════
    var BRAND_NAMES = opts.brandNames || {};
    function norm(x) { return String(x || '').replace(/[\s〔〕「」“”"'·．.。，,]/g, '').toLowerCase(); }
    function activityOf(ref) { return latest(function (e) { return e.eventType === 'activity' && e.payload.activityRef === ref; })[0] || null; }
    function approvalOf(ref) { return latest(function (e) { return e.eventType === 'saleApproval' && e.payload.approvalRef === ref; })[0] || null; }
    // 由居民原话推导结果：先问记得哪个品牌、什么特点，再匹配本场目标
    function recallResults(p, act) {
      var target = act ? BRAND_NAMES[act.payload.brandRef] || act.payload.brandRef : null;
      var b = p.brandAnswer === 'named' ? (target && norm(p.statedBrand) === norm(target) ? 'recalled' : p.statedBrand ? 'notRecalled' : 'UNKNOWN')
        : p.brandAnswer === 'cannotRecall' ? 'notRecalled' : 'UNKNOWN';           // unnamed／refused／none → UNKNOWN
      var pt = p.pointAnswer === 'cannotRecall' ? 'notRecalled' : 'UNKNOWN';    // 说出的卖点须由 V 核定后才能记 recalled／notRecalled
      if (p.stage === 'followUp' && !p.actualAt) { b = 'UNKNOWN'; pt = 'UNKNOWN'; }  // 未复访
      return { brandResult: b, pointResult: pt };
    }
    function gate13(s, e) {
      var p = e.payload, t = e.eventType;
      if (t === 'activity') {
        if (s.role !== '消体负责人' || p.ownerPersonRef !== s.person) return '场次负责人须为登录的消体负责人本人';
        if (assigneesOf(e.context.task).indexOf(s.person) < 0) return '原任务未分派给本人';
        var cur = activityOf(p.activityRef);
        if (cur && cur.payload.ownerPersonRef !== p.ownerPersonRef) return '本场已有唯一负责人（' + cur.payload.ownerPersonRef + '）';
        if (p.sandboxSaleApprovalRef) { var ap = approvalOf(p.sandboxSaleApprovalRef); if (!ap || ap.payload.revoked || ap.payload.activityRef !== p.activityRef) return '开启现场售卖须引用本场有效的模拟授权'; }
      }
      if (t === 'delivery' && p.activityRef) {
        if (!activityOf(p.activityRef)) return '场次不存在';
        if (p.verdict === 'submitted') {
          if (p.personRef !== s.person) return '只能提交本人交付，不能替同事报';
          if (assigneesOf(e.context.task).indexOf(s.person) < 0) return '原任务未分派给本人';
        } else {
          if (s.role !== '区域销售运营') return '不能核验交付（' + s.role + ' 无核验权；负责人不得自验）';
          if (p.personRef === s.person) return '拒绝自验：核验人与提交人相同';
        }
      }
      if (t === 'delivery' && !p.activityRef && s.role === '消体负责人' && p.verdict !== 'submitted') return '不能核验交付（负责人不得自验）';
      if (t === 'recall') {
        var act = activityOf(p.activityRef);
        if (!act) return '场次不存在';
        if (SB_ROSTER_IDS().indexOf(p.respondentRef) >= 0) return '受访者不能是员工：销售人员讲过的内容不能充当居民回答';
        if (p.stage === 'onSiteUnaided' && p.promptMode !== 'unaided') return '提示后作答不能记为当场无提示';
        if (p.stage === 'followUp' && !p.plannedAt) return '复访须记录约定时点';
        var cur2 = current(e.sourceSystem, e.sourceLine, 'recall');
        if (cur2 && cur2.payload.stage !== p.stage) return '复访不能覆盖当场记录（另起一条）';
        var exp = recallResults(p, act);
        if (s.role === '区域销售运营') {
          // V 独立核定：说出卖点的，可核定 recalled／notRecalled；其余须与原话推导一致
          if (p.brandResult !== exp.brandResult) return '品牌结果与居民原话不符';
          var vCanJudgePoint = p.pointAnswer === 'named' && !(p.stage === 'followUp' && !p.actualAt);
          if (!vCanJudgePoint && p.pointResult !== exp.pointResult) return '卖点结果与居民原话不符';
        } else if (p.brandResult !== exp.brandResult || p.pointResult !== exp.pointResult) return '结果须由居民原话推导（品牌 ' + exp.brandResult + '，卖点 ' + exp.pointResult + '）';
      }
      if (t === 'attribution') {
        if (!activityOf(p.activityRef)) return '场次不存在';
        if (p.state !== 'pending' && s.role !== '区域销售运营') return '活动归属只能由区域销售运营核定或撤证';
      }
      if (t === 'saleApproval' && s.role !== '业务授权管理岗') return '只有业务授权管理岗能登记模拟授权';
      if (t === 'onsiteSale') return saleCheck(s, e);
      return null;
    }
    // 现场售卖：逐笔按登录身份、本场、地点、SKU、事前签发与有效时段校验；不靠页面开关
    function saleCheck(s, e) {
      var p = e.payload, act = activityOf(p.activityRef);
      if (!act) return '场次不存在';
      if (!p.approvalRef) return '现场售卖默认关闭：无授权凭证';
      var ap = approvalOf(p.approvalRef);
      if (!ap) return '授权凭证不存在';
      var a = ap.payload, sold = Date.parse(p.soldAt);
      // 先报具体原因，最后才报本场是否开启
      if (a.revoked) return '授权已撤销';
      if (a.activityRef !== p.activityRef) return '错场：授权不属于本场';
      if (a.placeRef !== p.placeRef) return '错地点：授权地点为 ' + a.placeRef;
      if (a.sku !== e.context.sku) return '错 SKU：授权 SKU 为 ' + a.sku;
      if (a.grantedRoles.indexOf(s.role) < 0) return '岗位不在授权范围';
      // 严格事前：签发时刻必须早于交易时刻（同时或晚于均拒绝）；时间无法解析也拒绝
      var issued = Date.parse(a.issuedAt);
      if (isNaN(issued) || isNaN(sold)) return '授权或交易时间无效';
      if (!(issued < sold)) return '授权须早于交易（签发 ' + a.issuedAt + '，交易 ' + p.soldAt + '）';
      if (sold < Date.parse(a.validFrom) || sold > Date.parse(a.validTo)) return '不在授权有效时段（已过期或未生效）';
      if (act.payload.sandboxSaleApprovalRef !== p.approvalRef) return '本场未开启现场售卖（默认关闭）';
      return null;
    }
    function SB_ROSTER_IDS() { return roster.map(function (r) { return r.person; }); }

    // 查询原渠道事件；不从门店距离或任务奖励推算可购。
    function purchaseRoutes(context, at) {
      var time = Date.parse(at || clock());
      return latest(function (e) {
        return e.eventType === 'channel' &&
          ['city', 'community', 'sku', 'period', 'task', 'target'].every(function (key) {
            return e.context[key] === context[key];
          });
      }).map(function (e) {
        var p = e.payload, until = Date.parse(p.validUntil), observed = Date.parse(e.observedAt);
        var status = '待核', effective = 'unknown';
        if (!Number.isFinite(observed) || observed > time) status = '待核（观察时间）';
        else if (!Number.isFinite(until)) status = '待核（缺有效期）';
        else if (until <= time) status = '已过期｜请渠道负责人更新';
        else if (p.availability === 'unavailable') {
          effective = 'unavailable';
          status = '不可购｜请渠道负责人更正指引';
        } else if (p.availability === 'available' && p.resourceProofRef && p.resourceProofRef.trim()) {
          effective = 'available';
          status = '可购';
        } else if (p.availability === 'available') status = '待核（缺兑现凭证）';
        var entry = typeof p.purchaseEntry === 'string' ? p.purchaseEntry.trim() : '';
        var residentReady = effective === 'available';
        if (residentReady && e.context.channel !== '线下') {
          if (!entry || p.addressChecked !== true) {
            residentReady = false;
            status = !entry ? '待补下单入口' : '待核小区配送';
          }
        }
        return { channel: e.context.channel, node: e.context.node, availability: p.availability,
          purchaseEntry: entry, residentReady: residentReady, addressChecked: p.addressChecked === true,
          effective: effective, validUntil: p.validUntil, observedAt: e.observedAt,
          status: status, proof: p.resourceProofRef, owner: e.actorPerson };
      });
    }

    // 场次视图：唯一 A、状态、各人交付、可购、记忆、居民选择、归属、现场售卖
    function activityView(ref, at) {
      at = at || clock();
      var act = activityOf(ref);
      var task = act ? act.context.task : null;
      var owner = act ? act.payload.ownerPersonRef : null;
      var dl = latest(function (e) { return e.eventType === 'delivery' && e.payload.activityRef === ref; });
      var people = {};
      dl.forEach(function (e) {
        var p = e.payload.personRef, x = people[p] || (people[p] = { person: p, submitted: null, verdict: '未提交', role: null });
        if (e.payload.verdict === 'submitted' && e.actorPerson === p) { x.submitted = e.receivedAt; x.role = e.actorRole; if (x.verdict === '未提交') x.verdict = 'submitted'; }
      });
      dl.forEach(function (e) { if (e.payload.verdict !== 'submitted' && people[e.payload.personRef] && people[e.payload.personRef].submitted) people[e.payload.personRef].verdict = e.payload.verdict; });
      var list = Object.keys(people).map(function (k) { return people[k]; }).filter(function (x) { return x.submitted; });
      var ownerD = people[owner] || null;
      var state = !act ? 'assigned' : !ownerD || !ownerD.submitted ? 'accepted' : ownerD.verdict === 'verified' ? 'verified' : ownerD.verdict === 'returned' ? 'returned' : 'submitted';
      var completed = state === 'verified' && list.every(function (x) { return x.verdict === 'verified'; });
      var avail = act ? purchaseRoutes(act.context, at) : [];
      // 记忆：当场与复访分列；撤回为 UNKNOWN；核验状态独立
      var rec = latest(function (e) { return e.eventType === 'recall' && e.payload.activityRef === ref; }).map(function (e) {
        var p = e.payload, w = p.status === 'withdrawn';
        return { line: e.sourceLine, respondent: p.respondentRef, stage: p.stage, plannedAt: p.plannedAt, actualAt: p.actualAt, promptMode: p.promptMode,
          brandResult: w ? 'UNKNOWN' : p.brandResult, pointResult: w ? 'UNKNOWN' : p.pointResult, statedBrand: p.statedBrand, statedPoint: p.statedPoint,
          withdrawn: w, verified: isVerified(e), version: e.version, history: st.events.filter(function (x) { return x.eventType === 'recall' && x.sourceLine === e.sourceLine; }).length };
      });
      // 居民选择（与销售分开）
      var exps = latest(function (e) { return e.eventType === 'experience' && e.payload.activityRef === ref; });
      function sumOrUnknown(f) { if (!exps.length) return null; var v = 0; for (var i = 0; i < exps.length; i++) { var x = exps[i].payload[f]; if (x === null || x === undefined) return null; v += x; } return v; }
      var choices = { records: exps.length, visitors: sumOrUnknown('visitorCount'), samples: sumOrUnknown('sampleQty'), sampleUnit: exps.length ? exps[0].payload.sampleUnit || null : null,
        consents: exps.filter(function (e) { return e.payload.consentFollowupRef; }).length, members: exps.filter(function (e) { return e.payload.memberRef; }).length };
      // 活动归属：仅 V 已核的行投影入本场；撤证回待核；渠道净销只读引用
      var pos = projectPOS(st.events);
      // 按本场档期取原行净额；其他档期的退款单列为轨迹（按实际退款期冲减，不并入本档）
      var period = act ? act.context.period : null;
      var netOf = function (k) { return pos.lines.filter(function (l) { return (l.key === k || l.original === k) && l.period === period; }).reduce(function (a, l) { return a + l.amount; }, 0); };
      var laterOf = function (k) { return pos.lines.filter(function (l) { return l.original === k && l.period !== period; }).map(function (l) { return { key: l.key, period: l.period, day: l.day, amount: l.amount }; }); };
      var attr = latest(function (e) { return e.eventType === 'attribution' && e.payload.activityRef === ref; }).map(function (e) {
        var verifiedNow = e.payload.state === 'verified' && isVerified(e);
        return { key: e.payload.tradeLineKey, state: verifiedNow ? 'verified' : e.payload.state === 'withdrawn' ? '待核（已撤证）' : 'pending', proof: e.payload.proofRef, net: netOf(e.payload.tradeLineKey), laterRefunds: laterOf(e.payload.tradeLineKey), versions: st.events.filter(function (x) { return x.eventType === 'attribution' && x.sourceLine === e.sourceLine; }).length };
      });
      var attributed = attr.filter(function (x) { return x.state === 'verified'; }).reduce(function (a, x) { return a + x.net; }, 0);
      var sales = latest(function (e) { return e.eventType === 'onsiteSale' && e.payload.activityRef === ref; }).map(function (e) {
        var linked = pos.lines.some(function (l) { return l.key === e.payload.tradeLineKey; });
        return { key: e.payload.tradeLineKey, amount: e.payload.amount, approvalRef: e.payload.approvalRef, soldAt: e.payload.soldAt, by: e.actorPerson, state: linked ? '已关联 POS 原行' : '模拟交易已记录，待 POS 原行（不计净销）' };
      });
      return { activity: act, owner: owner, state: state, completed: completed, deliveries: list, availability: avail, recall: rec, choices: choices,
        attribution: attr, attributedVerified: attributed, onsiteSales: sales, saleOpen: !!(act && act.payload.sandboxSaleApprovalRef && approvalOf(act.payload.sandboxSaleApprovalRef) && !approvalOf(act.payload.sandboxSaleApprovalRef).payload.revoked) };
    }
    function channelNet(channel, period) { var pos = projectPOS(st.events); return pos.lines.filter(function (l) { return l.channel === channel && (!period || l.period === period); }).reduce(function (a, l) { return a + l.amount; }, 0); }

    // 决定草稿：按保存当时的系统建议检查动作与理由，并留存建议快照（决定事件的 evidence 引用它）
    function draftDecision(session, d) {
      var s = sessionOf(session);
      if (!s || s.role !== '城市经理') return { ok: false, reason: '登录岗位无此写权限' };
      var a = investmentAdvice(d.ctx);
      a.suggestedAction = a.action;
      var reason = String(d.reason || '').trim();
      if (d.action === a.suggestedAction && !reason) reason = adoptionReason(a.notice);
      var why = checkDecisionDraft(d.action, reason, a.notice);
      if (why) { audit({ kind: 'REJECTED', by: s.person, role: s.role, ref: d.line, type: 'decision', reason: why }); persist(); return { ok: false, reason: why }; }
      var at = clock(), snapRef = 'SIM-SUGG-' + d.line;
      var snap = { ref: snapRef, at: at, notice: a.notice, suggestedAction: a.suggestedAction, gain: a.gain, line: a.line, double: a.double,
        items: a.items, missingItems: a.items, basis: a.basis, matched: a.basis.matched, cost: a.basis.cost, verifiedEvidence: a.basis.verifiedEvidence,
        labor: a.labor.map(function (x) { return { line: x.line, state: x.state, counted: x.counted }; }), staff: { employees: a.staff.employees, visits: a.staff.visits, hours: a.staff.hours },
        target: a.target ? a.target.id : null };
      var e = makeEvent({ id: 'SIM-' + d.line + '-v1', sourceSystem: 'SIM-ICA', sourceLine: d.line, eventType: 'decision', context: d.ctx, actorRole: '城市经理', actorPerson: s.person, observedAt: at,
        evidence: [{ evidenceId: snapRef, sourceSystem: 'SIM-ICA-ASSESS', reference: '系统建议快照：' + a.notice, objectId: d.line, window: d.ctx.period, asOf: at, ownerRole: '系统建议', access: 'read', version: '1', verifier: null }],
        payload: { action: d.action, basisRefs: d.basisRefs || [], reason: reason, nextReview: d.nextReview || null, authorityRef: d.authorityRef || null, state: 'submitted', requestedAmount: d.requestedAmount === undefined ? null : d.requestedAmount } });
      var r = write(session, e);
      if (r.ok) { st.snapshots[snapRef] = snap; persist(); }
      return r.ok ? { ok: true, event: r.event, snapshot: snap, adopted: d.action === a.suggestedAction } : r;
    }
    // 决定历史：每条决定的当时系统建议、本人决定、理由、依据与各版本状态
    function decisionHistory(ctx) {
      var lines = {};
      st.events.forEach(function (e) { if (e.eventType === 'decision' && e.context.task === ctx.task) (lines[e.sourceLine] = lines[e.sourceLine] || []).push(e); });
      return Object.keys(lines).map(function (k) {
        var vs = lines[k].sort(function (a, b) { return a.version - b.version; }), cur = vs[vs.length - 1];
        var ref = (cur.evidence || []).map(function (x) { return x.evidenceId; }).find(function (x) { return x.indexOf('SIM-SUGG-') === 0; });
        var snap = ref ? st.snapshots[ref] || null : null;
        return { line: k, suggestion: snap, suggestedAction: snap ? snap.suggestedAction : null, action: cur.payload.action, adopted: snap ? snap.suggestedAction === cur.payload.action : null,
          reason: cur.payload.reason, basisRefs: cur.payload.basisRefs, state: cur.payload.state, requestedAmount: cur.payload.requestedAmount,
          versions: vs.map(function (v) { return { id: v.id, version: v.version, state: v.payload.state, at: v.receivedAt, by: v.actorPerson }; }) };
      }).sort(function (a, b) { return (parseInt(b.line.replace(/\D/g, ''), 10) || 0) - (parseInt(a.line.replace(/\D/g, ''), 10) || 0); });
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
      setSnapshot: function (ref, data) { st.snapshots[ref] = data; persist(); },
      draftDecision: draftDecision, decisionHistory: decisionHistory,
      storeChain: storeChain, staffView: staffView, laborView: laborView, nextCandidate: nextCandidate, investmentAdvice: investmentAdvice,
      activityOf: activityOf, approvalOf: approvalOf, activityView: activityView, purchaseRoutes: purchaseRoutes, recallResults: recallResults, channelNet: channelNet,
      snapshot: function (ref) { return st.snapshots[ref] || null; },
      tasksOf: tasksOf, assigneesOf: assigneesOf, deliveryView: deliveryView, targetAsOf: targetAsOf, allocationView: allocationView, investmentView: investmentView,
      activity: function (ref) { return st.activities[ref] || null; },
      reset: function () { st.events = []; st.conflicts = []; st.audit = []; st.activities = {}; st.snapshots = {}; st.seq = 0; persist(); },
      persist: persist
    };
  }

  // CloudBase 巡店盘点快照（inventory_snapshot）→ 库存观察的位置：有货且上架=货架；有货未上架=后仓；无货=无；未采集=UNKNOWN
  function locationFromSnapshot(sw) {
    if (!sw) return null;
    var onShelf = sw.on_shelf, oos = sw.oos_flag;
    if (onShelf === 'no_data' || oos === 'no_data' || onShelf === undefined || oos === undefined) return null;
    if (oos === true) return 'none';
    return onShelf === true ? 'shelf' : 'backroom';
  }

  return {
    CONFIG: CONFIG, ROLES: ROLES, WRITE_RIGHTS: WRITE_RIGHTS, locationFromSnapshot: locationFromSnapshot,
    makeEvent: makeEvent, projectPOS: projectPOS, assess: assess, signCheck: signCheck,
    ACTION_LABEL: ACTION_LABEL, suggestedAction: suggestedAction, adoptionReason: adoptionReason, checkDecisionDraft: checkDecisionDraft,
    createLedger: createLedger, refOf: refOf, nowIso: nowIso, clone: clone
  };
});
