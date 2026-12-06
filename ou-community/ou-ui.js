/*
 * ICA 小区投资模块 · 五岗页面渲染（原 ICA 与小区投资入口共用）
 * 依赖：ou-core.js、ou-sandbox-data.js；可选 infinity-cloudbase/cloudbase-client.js（登录身份）。
 * 沙箱底账存在本机 localStorage（同源共享）；真实四账、Target Graph、Budget Machine 未接通（UNKNOWN）。
 */
(function (root) {
  'use strict';
  var Core = root.OUCore, SB = root.OUSandbox;
  var KEY = 'ou_ica_community_v1_1', FIX_KEY = 'ou_ica_community_fixture', SES_KEY = 'ou_ica_community_session';
  var C = SB.CTX, LB = SB.LABELS;

  var mem = {};
  var store = {
    get: function (k) { try { return root.localStorage.getItem(k); } catch (e) { return mem[k] || null; } },
    set: function (k, v) { try { root.localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    del: function (k) { try { root.localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
  };
  function fixture() { return store.get(FIX_KEY) || 'normal'; }
  function grants() { return [Object.assign({}, SB.GRANT_BASE, SB.FIXTURES[fixture()].grant)]; }
  var ledger = Core.createLedger({
    load: function () { try { return JSON.parse(store.get(KEY)); } catch (e) { return null; } },
    save: function (s) { store.set(KEY, JSON.stringify(s)); }
  }, { roster: SB.ROSTER, grants: grants });
  SB.seed(Core, ledger);

  var App = { ledger: ledger, session: null, tab: 'xm', host: 'module', msg: null, containers: [] };

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function L(x) { return LB[x] ? LB[x] : (x === null || x === undefined ? '—' : x); }
  function yuan(v) { return v === null || v === undefined ? 'UNKNOWN' : (v < 0 ? '−' : '') + '¥' + Math.abs(v).toLocaleString('zh-CN'); }
  function signed(v) { return v === null || v === undefined ? 'UNKNOWN' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v); }
  function seq(prefix) { ledger.state.seq++; ledger.persist(); return prefix + '-' + ledger.state.seq; }
  function ctx(over) { return Object.assign({}, C, over || {}); }
  function sess() { return App.session ? { person: App.session.person } : null; }
  function stamp() { return Core.nowIso(); }
  function say(kind, text) { App.msg = { kind: kind, text: text }; }

  // ── 登录：沿用 ICA 的 CloudBase 登录（mock 时用工号），工号对花名册取岗位 ──
  App.loginWith = function (loginId) {
    var r = SB.ROSTER.find(function (x) { return x.person === String(loginId || '').trim(); });
    App.session = r ? { person: r.person, role: r.role, name: r.name, city: r.city, scope: r.scope, loginId: loginId } : null;
    if (App.session) store.set(SES_KEY, App.session.person); else store.del(SES_KEY);
    return App.session;
  };
  App.restore = function () { var p = store.get(SES_KEY); return p ? App.loginWith(p) : null; };
  App.logout = function () { App.session = null; store.del(SES_KEY); };

  // ── 卡片片段 ────────────────────────────────────────────────────────
  function card(title, body, extra) { return '<div class="ou-card"' + (extra || '') + '><div class="ou-h">' + title + '</div>' + body + '</div>'; }
  function kv(rows) { return '<div class="ou-kv">' + rows.map(function (r) { return '<div><span>' + r[0] + '</span><b' + (r[2] ? ' id="' + r[2] + '"' : '') + '>' + r[1] + '</b></div>'; }).join('') + '</div>'; }
  function tag(t, cls) { return '<span class="ou-tag ' + (cls || '') + '">' + t + '</span>'; }
  function msgBox() { if (!App.msg) return ''; var m = App.msg; App.msg = null; return '<div class="ou-msg ' + m.kind + '" id="ou-msg" role="status">' + esc(m.text) + '</div>'; }
  function assumption() { return '<div class="ou-note">沙箱 · 全部业务数字 ASSUMPTION · 真实四账/Target Graph/Budget Machine 回传 UNKNOWN</div>'; }

  function taskCard() {
    var t = ledger.taskOf(C.task), tg = ledger.latest(function (e) { return e.eventType === 'target'; })[0];
    var touch = ledger.latest(function (e) { return e.eventType === 'channel'; });
    return card('原任务 · ' + esc(C.task), kv([
      ['上级目标', esc(L(C.target)) + (tg ? '（生效 ' + esc(tg.payload.effectiveAt.slice(0, 10)) + '）' : '（待补目标）')],
      ['本次要交付', esc(t ? t.payload.action : '—')],
      ['目标小区', esc(L(C.community))], ['SKU × 档期', esc(L(C.sku)) + ' × ' + esc(L(C.period))],
      ['执行人', esc(t ? t.payload.assignee : '—')], ['结果截止', esc(t && t.payload.resultDue ? t.payload.resultDue.replace('T', ' ').slice(0, 16) : '—')],
      ['后续购买触点', touch.length ? touch.map(function (e) { return esc(e.context.channel + '·' + L(e.context.node)); }).join('；') : '渠道负责人未落实']
    ]), ' id="ou-task-card"');
  }

  // ── ① 美顾：从原任务登记社区体验 ──────────────────────────────────────
  function panelBA() {
    var mine = ledger.latest(function (e) { return e.eventType === 'experience' && e.actorPerson === App.session.person; });
    var del = ledger.latest(function (e) { return e.eventType === 'delivery' && e.actorPerson === App.session.person; });
    var pos = ledger.projectPOS();
    var form = card('登记社区体验（' + esc(L(C.community)) + '）',
      '<label>体验菜品与 SKU<input id="ou-exp-dish" value="葱油拌面试吃 · NJ-01"></label>' +
      '<div class="ou-row"><label>试吃份数<input id="ou-exp-taste" type="number" min="0" value="40"></label><label>自愿跟进（人数，不留个人信息）<input id="ou-exp-consent" type="number" min="0" value="6"></label></div>' +
      '<label class="ou-check"><input id="ou-exp-oos" type="checkbox"> 现场缺货</label>' +
      '<label>现场证据引用（照片编号等）<input id="ou-exp-proof" value="SIM-PHOTO-WSC-01"></label>' +
      '<button class="ou-btn" data-act="exp-save" id="ou-exp-save">保存体验（不计销售）</button>' +
      '<div class="ou-note">交换合同只传引用（activityRef、consentFollowupRef）；明细留在本机沙箱活动表。没有购买时，销售行为零。</div>');
    var list = mine.map(function (e) {
      var a = ledger.activity(e.payload.activityRef) || {};
      return '<div class="ou-line" data-exp="' + esc(e.id) + '"><b>' + esc(e.payload.activityRef) + '</b> · 原任务 ' + esc(e.payload.taskRef) + ' · ' + esc(e.receivedAt ? e.receivedAt.slice(5, 16).replace('T', ' ') : '') +
        '<br>' + esc(a.dish || '') + ' · 试吃 ' + esc(a.taste) + ' 份 · 自愿跟进 ' + esc(a.consent) + ' 人' + (a.oos ? ' · ' + tag('缺货', 'red') : '') + ' · 证据 ' + esc(a.proof || '—') + '</div>';
    }).join('') || '<div class="ou-empty">还没有体验记录</div>';
    var saved = card('我的体验记录', '<div id="ou-exp-list">' + list + '</div>' +
      kv([['本档销售行（体验不计）', String(pos.lines.filter(function (l) { return l.kind === 'sale'; }).length), 'ou-ba-salelines'], ['交付状态', del.length ? '已上报主管（' + esc(del[0].payload.verdict) + '）' : '未上报', 'ou-ba-delivery']]) +
      '<button class="ou-btn ghost" data-act="exp-deliver" id="ou-exp-deliver"' + (mine.length ? '' : ' disabled') + '>提交交付，上报主管</button>' +
      '<div class="ou-note">下一步：渠道负责人落实购买触点；本页不显示 ROI 与放款。</div>');
    return taskCard() + form + saved;
  }

  // ── ② 渠道负责人：落实居民实际可购买的触点 ───────────────────────────
  function panelCH() {
    var rows = ledger.latest(function (e) { return e.eventType === 'channel'; });
    return card('原门店任务 · ' + esc(L('SIM-WSC')), kv([['服务小区', esc(L(C.community))], ['原任务', esc(C.task)], ['SKU', esc(L(C.sku))]])) +
      card('落实购买触点',
        '<div class="ou-row"><label>成交渠道<select id="ou-ch-channel"><option>线下</option><option>线上</option><option>O2O</option></select></label>' +
        '<label>履约节点<select id="ou-ch-node"><option value="SIM-WSC">吴所村社区店（门店）</option><option value="SIM-O2O-HUB">O2O 前置仓（占位）</option></select></label></div>' +
        '<label>店主承诺／协议引用<input id="ou-ch-agr" value="SIM-AGR-WSC-01"></label>' +
        '<div class="ou-row"><label>价盘引用<input id="ou-ch-price" value="SIM-PRICE-NJ-01"></label><label>资源兑现凭证<input id="ou-ch-proof" value=""></label></div>' +
        '<button class="ou-btn" data-act="ch-save" id="ou-ch-save">登记触点</button>' +
        '<div class="ou-note">只记录触点、承诺与兑现；不代录消费者购买（POS 由区域销售运营导入）。</div>') +
      card('已落实触点', '<div id="ou-ch-list">' + (rows.map(function (e) {
        return '<div class="ou-line"><b>' + esc(e.context.channel) + '</b> → 履约 ' + esc(L(e.context.node)) + ' · 协议 ' + esc(e.payload.agreementRef || '待补') + ' · 价盘 ' + esc(e.payload.priceLadderRef || '待补') + ' · 兑现 ' + (e.payload.resourceProofRef ? esc(e.payload.resourceProofRef) : tag('待补', 'amber')) + '</div>';
      }).join('') || '<div class="ou-empty">尚未登记</div>') + '</div>');
  }

  // ── ③ 区域销售运营：订单、履约、退款与小区归属 ────────────────────────
  function posSummary(p) {
    return kv([
      ['12-01 净销', yuan(p.days['2026-12-01'] || 0), 'ou-day1'], ['12-02 净销', yuan(p.days['2026-12-02'] || 0), 'ou-day2'],
      ['目标小区', yuan(p.areas.matched || 0), 'ou-area-matched'], ['其他小区', yuan(p.areas.other || 0), 'ou-area-other'],
      ['待归属余额', yuan(p.areas.pending || 0), 'ou-area-pending'], ['城市合计', yuan(p.city), 'ou-city']
    ]);
  }
  function panelOPS() {
    var p = ledger.projectPOS(), v = ledger.verifiedLines(), cf = p.conflicts.concat(ledger.state.conflicts);
    var lines = p.lines.map(function (l) {
      var st = l.kind === 'refund' ? tag('退款冲减 ' + esc(l.original), 'amber') : v[l.key] === 'verified' ? tag('已核', 'green') : v[l.key] === 'returned' ? tag('退回补证', 'red') : tag('待核', 'amber');
      var btn = l.kind === 'sale' && v[l.key] !== 'verified' ? ' <button class="ou-mini" data-act="ops-verify" data-key="' + esc(l.key) + '">核对</button><button class="ou-mini ghost" data-act="ops-return" data-key="' + esc(l.key) + '">退回</button>' : '';
      return '<tr><td>' + esc(l.key.replace('SIM-TX-', '')) + '</td><td>' + esc(l.day.slice(5)) + '</td><td>' + esc(l.channel) + '</td><td>' + esc(L(l.area)) + '</td><td class="num">' + yuan(l.amount) + '</td><td>' + st + btn + '</td></tr>';
    }).join('');
    var ful = p.fulfils.map(function (f) { return '<div class="ou-line">履约 ' + esc(f.key.replace('SIM-TX-', '')) + ' ' + yuan(f.amount) + ' @ ' + esc(L(f.node)) + ' → ' + (f.countedWith ? '与成交同一交易键，只计一次' : tag('无对应成交，待核', 'amber')) + '</div>'; }).join('');
    return card('待核清单 · POS 导入', '<div class="ou-btns"><button class="ou-btn" data-act="ops-import" id="ou-ops-import">导入 POS 样例（04 七行）</button>' +
      '<button class="ou-btn ghost" data-act="ops-resend" id="ou-ops-resend">整批重送</button></div>' +
      '<div class="ou-btns"><button class="ou-mini ghost" data-act="ops-alt710" id="ou-ops-alt710">注入：同交易键履约报 710</button><button class="ou-mini ghost" data-act="ops-same610" id="ou-ops-same610">注入：同来源行改报 610</button></div>') +
      card('小区归属与城市合计', posSummary(p) + '<div class="ou-note">日合计 = 小区归属合计 = 城市合计；待归属余额单列，不猜测匹配。</div>', ' id="ou-pos-summary"') +
      card('原单行（成交与退款）', p.lines.length ? '<table class="ou-tbl" id="ou-pos-table"><tr><th>交易键</th><th>有效日</th><th>渠道</th><th>归属</th><th>金额</th><th>核验</th></tr>' + lines + '</table>' + ful : '<div class="ou-empty">尚未导入</div>') +
      card('冲突与待核（' + cf.length + '）', '<div id="ou-conflicts">' + (cf.map(function (c) { return '<div class="ou-line">' + tag('待核', 'red') + ' ' + esc(c.key) + '：已接收 ' + yuan(c.old) + '，新报 ' + yuan(c.incoming) + '（保留已接收值）</div>'; }).join('') || '<div class="ou-empty">无</div>') + '</div>');
  }

  // ── ④ 财务：投入、漏损、可比基准与增量贡献 ────────────────────────────
  function panelFIN() {
    var cv = ledger.cityView(C), fi = cv.finance, a = cv.assessment;
    var costRows = fi.costs.map(function (e) { return '<div class="ou-line">' + esc(e.payload.costLine) + ' · ' + esc(e.payload.category) + ' · ' + (e.payload.amount === null ? tag('原件已撤', 'red') : yuan(e.payload.amount)) + ' · v' + e.version + '</div>'; }).join('');
    var baseRows = fi.baselines.map(function (e) { return '<div class="ou-line">' + esc(e.payload.windowRef) + ' · 无活动净销 ' + (e.payload.netSales === null ? tag('原件缺失', 'red') : yuan(e.payload.netSales)) + ' · ' + esc(e.payload.comparison) + ' · 漏损 ' + (e.payload.leakage === null ? tag('原件已撤', 'red') : yuan(e.payload.leakage)) + ' · v' + e.version + '</div>'; }).join('');
    return card('登记投入与基准（财务核验）',
      '<div class="ou-row"><label>Brand 投入<input id="ou-fin-brand" type="number" value="80"></label><label>Trade 投入<input id="ou-fin-trade" type="number" value="60"></label><label>Shopper 投入<input id="ou-fin-shopper" type="number" value="40"></label></div>' +
      '<div class="ou-row"><label>无活动窗口 W1<input id="ou-fin-w1" type="number" value="600"></label><label>无活动窗口 W2<input id="ou-fin-w2" type="number" value="700"></label><label>漏损<input id="ou-fin-loss" type="number" value="100"></label></div>' +
      '<button class="ou-btn" data-act="fin-save" id="ou-fin-save">登记（核验通过）</button>' +
      '<div class="ou-note">毛利桥接系数 ' + Core.CONFIG.grossBridge + '×' + Core.CONFIG.contributionShare + '（配置，ASSUMPTION）</div>') +
      card('增量贡献', kv([
        ['已投', yuan(fi.cost), 'ou-fin-cost'], ['目标小区净销', yuan(cv.pos.areas.matched || 0)], ['漏损', yuan(fi.loss), 'ou-fin-loss-v'],
        ['基准 W1 → 净贡献', signed(a.gain[0]), 'ou-gain1'], ['基准 W2 → 净贡献', signed(a.gain[1]), 'ou-gain2'], ['保本线（基准）', a.line === 'UNKNOWN' ? 'UNKNOWN' : yuan(a.line), 'ou-line'],
        ['双基准', a.double, 'ou-double']
      ]) + '<div class="ou-notice ' + (a.notice.indexOf('暂缓') === 0 ? 'amber' : '') + '" id="ou-fin-notice">' + esc(a.notice) + '</div>' + missingList(a)) +
      card('逐项撤证（演示缺件定位）', '<div class="ou-btns"><button class="ou-mini ghost" data-act="fin-drop-cost" id="ou-drop-cost">撤投入原件</button><button class="ou-mini ghost" data-act="fin-drop-loss" id="ou-drop-loss">撤漏损原件</button><button class="ou-mini ghost" data-act="fin-drop-base" id="ou-drop-base">撤可比基准 W2</button><button class="ou-mini" data-act="fin-restore" id="ou-fin-restore">补回原件</button></div><div class="ou-note">撤证写新版本（previousRef 指回原行），历史保留。</div>') +
      card('原件与版本', costRows + baseRows || '<div class="ou-empty">尚未登记</div>') + trailCard() +
      card('预算回执通道测试', '<button class="ou-mini ghost" data-act="fin-fake-receipt" id="ou-fake-receipt">测试：业务端冒写预算回执</button><div class="ou-note">只有经认证的预算端通道（SIM-BUDGET）能写回执。</div>');
  }
  function missingList(a) {
    if (!a.missingItems.length) return '';
    return '<div class="ou-missing" id="ou-missing">' + a.missingItems.map(function (m) { return '<div>缺件：' + esc(m.what) + ' → 补证岗位：<b>' + esc(m.role) + '</b></div>'; }).join('') + '</div>';
  }
  function trailCard() {
    var t = ledger.moneyTrail(C);
    var d = t.decision.filter(function (x) { return x.payload.state === 'approved'; });
    return card('经营决定 · 预算授权 · 实际支付（分别记录）', kv([
      ['经营决定', d.length ? esc(d.map(function (x) { return x.sourceLine + ' ' + ({ repeat: '同规模再试', adjust: '调整', stop: '停止', wait: '先补证' })[x.payload.action] + '（模拟签认）'; }).join('；')) : '未签认', 'ou-trail-decision'],
      ['预算授权', esc(t.authorizationState), 'ou-trail-auth'], ['实际支付', esc(t.paymentState), 'ou-trail-pay'], ['已释放金额', yuan(t.released), 'ou-trail-released']
    ]), ' id="ou-trail"');
  }

  // ── ⑤ 城市经理：城市目标 → 小区 → SKU × 档期 ───────────────────────────
  var ACT = { repeat: '同规模再试', adjust: '调整', stop: '停止', wait: '先补证' };
  function panelCM() {
    var cv = ledger.cityView(C), a = cv.assessment, p = cv.pos;
    var drafts = ledger.latest(function (e) { return e.eventType === 'decision' && e.context.task === C.task; }).sort(function (x, y) { return (parseInt(y.sourceLine.replace(/\D/g, ''), 10) || 0) - (parseInt(x.sourceLine.replace(/\D/g, ''), 10) || 0); });
    var ev = ledger.verifiedEvidence().filter(function (x, i, arr) { return arr.indexOf(x) === i; });
    var grant = grants()[0];
    var head = '<div class="ou-crumb">' + esc(L(C.target)) + ' → ' + esc(L(C.community)) + ' → ' + esc(L(C.sku)) + ' × ' + esc(L(C.period)) + '</div>';
    var first = card('小区投资 · 第一屏', head + kv([
      ['目标', cv.target ? esc(cv.target.payload.targetRef) + '（生效 ' + esc(cv.target.payload.effectiveAt.slice(0, 10)) + '）' : '待补目标'],
      ['已投', yuan(cv.finance.cost), 'ou-cm-cost'],
      ['已核：目标小区净销', yuan(p.areas.matched || 0), 'ou-cm-matched'], ['其他小区', yuan(p.areas.other || 0)], ['待归属余额', yuan(p.areas.pending || 0), 'ou-cm-pending'], ['城市合计', yuan(p.city), 'ou-cm-city'],
      ['未核订单行', String(cv.unverified.length), 'ou-cm-unverified'],
      ['净贡献（基准 600／700）', signed(a.gain[0]) + '／' + signed(a.gain[1]), 'ou-cm-gain'], ['保本线', a.line === 'UNKNOWN' ? 'UNKNOWN' : yuan(a.line), 'ou-cm-line']
    ]) + '<div class="ou-notice ' + (a.notice.indexOf('暂缓') === 0 ? 'amber' : '') + '" id="ou-cm-notice">建议：' + esc(a.notice) + '</div>' + missingList(a) +
      '<div class="ou-note">依据（已核证据）：' + (ev.length ? esc(ev.join('、')) : '无') + '</div>', ' id="ou-cm-first"');
    var form = card('下一档决定', '<div class="ou-radio" id="ou-cm-actions">' + Object.keys(ACT).map(function (k, i) { return '<label><input type="radio" name="ou-act" value="' + k + '"' + (k === 'wait' ? ' checked' : '') + '> ' + ACT[k] + '</label>'; }).join('') + '</div>' +
      '<label>理由<textarea id="ou-cm-reason">两个基准跨保本线（+20／−20），先补齐可比基准再定。</textarea></label>' +
      '<div class="ou-row"><label>下一复核<input id="ou-cm-review" type="date" value="2026-12-20"></label><label>申请金额（下一档）<input id="ou-cm-amount" type="number" value="180"></label></div>' +
      '<div class="ou-row"><label>授权引用<input id="ou-cm-auth" value="SIM-AUTH"></label><label>依据引用<input id="ou-cm-basis" value="' + esc(ev.join(',')) + '"></label></div>' +
      '<div class="ou-btns"><button class="ou-btn ghost" data-act="cm-draft" id="ou-cm-draft">保存决定（待签认）</button></div>' +
      '<div class="ou-note">当前授权：' + esc(grant.id) + '，截至 ' + esc(grant.end) + '，限额 ' + yuan(grant.cap) + '（测试夹具：' + esc(SB.FIXTURES[fixture()].label) + '）。签认只形成模拟经营决定，不触发预算授权与支付。</div>');
    var list = card('决定记录', '<div id="ou-cm-decisions">' + (drafts.map(function (d) {
      var st = d.payload.state === 'approved' ? tag('已签认（模拟）', 'green') : tag('待签认', 'amber');
      return '<div class="ou-line"><b>' + esc(d.sourceLine) + '</b> ' + esc(ACT[d.payload.action]) + ' · 申请 ' + yuan(d.payload.requestedAmount) + ' · v' + d.version + ' ' + st +
        (d.payload.state !== 'approved' ? ' <button class="ou-mini" data-act="cm-sign" data-line="' + esc(d.sourceLine) + '" data-ver="' + d.version + '">签认</button>' : '') + '<br><span class="ou-sub">' + esc(d.payload.reason) + '</span></div>';
    }).join('') || '<div class="ou-empty">尚无决定</div>') + '</div>');
    return first + form + list + trailCard();
  }

  function booksCard() {
    var b = ledger.fourBooks(C.task, C.target);
    return card('四账追溯（原任务 ' + esc(C.task) + ' × 目标 ' + esc(C.target) + '）', Object.keys(b).map(function (k) {
      return '<details><summary>' + esc(k) + '（' + b[k].length + '）</summary>' + b[k].map(function (e) { return '<div class="ou-line ou-sub">' + esc(e.eventType) + ' · ' + esc(e.id) + ' · v' + e.version + ' · ' + esc(e.actorRole) + '</div>'; }).join('') + '</details>';
    }).join(''), ' id="ou-books"');
  }

  function panelMine() {
    var s = App.session, g = grants()[0];
    var audit = ledger.state.audit.slice(0, 15).map(function (a) { return '<div class="ou-line ou-sub">' + esc(a.at.slice(5, 19).replace('T', ' ')) + ' · ' + esc(a.kind) + ' · ' + esc(a.role || '') + ' ' + esc(a.by || '') + ' · ' + esc(a.type || '') + (a.reason ? ' · ' + esc(a.reason) : '') + '</div>'; }).join('');
    var lg = SB.LEGACY.map(function (e) { var v = ledger.legacyView(e); return '<div class="ou-line">' + esc(v.id) + ' · ' + esc(e.payload.reason) + ' · ' + tag(esc(v.state), 'amber') + '</div>'; }).join('');
    return card('我的身份', kv([['登录工号', esc(s.person)], ['岗位', esc(s.role)], ['城市', esc(L(s.city))], ['责任范围', s.scope === '*' ? '全城' : esc(L(s.scope))], ['身份来源', esc(App.idSource || '沙箱模拟会话')]]) +
      '<button class="ou-btn ghost" data-act="logout" id="ou-logout">切换岗位（退出）</button>') +
      (s.role === '城市经理' || s.role === '财务' ? card('测试夹具 · 授权登记（ASSUMPTION）', kv([['授权', esc(g.id) + ' · ' + esc(g.person)], ['截至', esc(g.end)], ['限额', yuan(g.cap)]]) +
        '<div class="ou-btns">' + Object.keys(SB.FIXTURES).map(function (k) { return '<button class="ou-mini' + (k === fixture() ? '' : ' ghost') + '" data-act="fixture" data-fix="' + k + '" id="ou-fix-' + k + '">' + esc(SB.FIXTURES[k].label) + '</button>'; }).join('') + '</div>') : '') +
      card('旧记录（只读）', lg) + card('写入审计（最近 15 条）', audit || '<div class="ou-empty">无</div>', ' id="ou-audit"') +
      card('沙箱', '<button class="ou-mini ghost" data-act="reset" id="ou-reset">清空本机沙箱底账</button>');
  }

  var MAIN = { '美顾': panelBA, '渠道负责人': panelCH, '区域销售运营': panelOPS, '财务': panelFIN, '城市经理': panelCM };
  function body(tab) {
    var s = App.session;
    if (!s) return '<div class="ou-empty">请先登录</div>';
    var main = MAIN[s.role];
    if (!main) return card('无小区投资岗位', '<div class="ou-note">' + esc(s.role) + ' 不在本模块五个岗位内。</div>');
    if (tab === 'xp') return panelMine();
    if (tab === 'xl') {
      if (s.role === '美顾') return panelBA().split('<div class="ou-card"').slice(-1).map(function (x) { return '<div class="ou-card"' + x; })[0] + booksCard();
      if (s.role === '渠道负责人') return panelCH() + booksCard();
      if (s.role === '区域销售运营') { var p = ledger.projectPOS(); return card('POS 一本账', posSummary(p)) + booksCard(); }
      return trailCard() + booksCard();
    }
    if (tab === 'xd' && ['区域销售运营', '财务', '城市经理'].indexOf(s.role) >= 0) return card('店内', '<div class="ou-note">本岗没有店内动作；店内由美顾登记体验、渠道负责人落实触点。</div>') + booksCard();
    return main();
  }

  App.render = function () {
    App.containers.forEach(function (c) {
      if (!c.el) return;
      if (c.mode === 'ica') {
        var s = App.session;
        c.el.innerHTML = msgBox() + (s && s.role === '美顾' ? panelBA() : card('小区投资 · 社区体验', '<div class="ou-note">' + (s ? '当前登录岗位「' + esc(s.role) + '」不能在原 ICA 登记社区体验。' : '当前 ICA 登录工号不在小区投资花名册（请用美顾工号，如 SIM-BA-01）。') + '</div><a class="ou-btn ghost" href="ou-community-invest.html">打开小区投资岗位入口</a>'));
      } else {
        c.el.innerHTML = msgBox() + assumption() + body(App.tab);
      }
    });
    if (App.onRender) App.onRender();
  };

  // ── 动作 ──────────────────────────────────────────────────────────────
  function val(id) { var el = root.document.getElementById(id); return el ? el.value : null; }
  function num(id) { var v = val(id); return v === '' || v === null ? null : Number(v); }
  function report(r, okText) {
    if (r.ok && r.result === 'STORED') say('ok', okText);
    else if (r.result === 'DUPLICATE') say('warn', '重复：同一来源行已收过，不重复入账');
    else if (r.result === 'CONFLICT') say('err', '同键异值：已转人工复核，保留已接收值');
    else say('err', /^拒绝/.test(r.reason) ? r.reason : '拒绝：' + r.reason);
    return r;
  }
  var acts = {
    'exp-save': function () {
      var n = seq('ACT'), ref = 'SIM-' + n, consent = num('ou-exp-consent') || 0;
      var e = Core.makeEvent({ id: 'SIM-EXP-' + n, sourceSystem: 'SIM-ICA', sourceLine: 'EXP-' + n, eventType: 'experience', context: ctx(), actorRole: '美顾', actorPerson: App.session.person, observedAt: stamp(),
        evidence: val('ou-exp-proof') ? [{ evidenceId: 'SIM-EVID-EXP-' + n, sourceSystem: 'SIM-ICA', reference: val('ou-exp-proof'), objectId: ref, window: C.period, asOf: stamp(), ownerRole: '美顾', access: 'pending', version: '1', verifier: null }] : [],
        payload: { taskRef: C.task, activityRef: ref, consentFollowupRef: consent > 0 ? 'SIM-CONSENT-' + n : null } });
      var r = report(ledger.write(sess(), e), '体验已保存，已挂到原任务 ' + C.task + '；销售行不变');
      if (r.ok) ledger.setActivity(ref, { dish: val('ou-exp-dish'), taste: num('ou-exp-taste'), consent: consent, oos: !!(root.document.getElementById('ou-exp-oos') || {}).checked, proof: val('ou-exp-proof') });
    },
    'exp-deliver': function () {
      var n = seq('DLV');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-ICA', sourceLine: 'DLV-' + App.session.person, eventType: 'delivery', context: ctx(), actorRole: '美顾', actorPerson: App.session.person, observedAt: stamp(),
        payload: { taskRef: C.task, personRef: App.session.person, orderRef: null, verdict: 'submitted' } })), '交付已上报主管（原任务 ' + C.task + '）');
    },
    'ch-save': function () {
      var ch = val('ou-ch-channel'), node = val('ou-ch-node'), n = seq('CH');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-ICA', sourceLine: 'CH-' + ch + '-' + node, eventType: 'channel', context: ctx({ channel: ch, node: node }), actorRole: '渠道负责人', actorPerson: App.session.person, observedAt: stamp(),
        payload: { nodeRef: node + '/' + ch, agreementRef: val('ou-ch-agr') || null, priceLadderRef: val('ou-ch-price') || null, resourceProofRef: val('ou-ch-proof') || null } })), '已登记触点：' + ch + ' → ' + L(node));
    },
    'ops-import': function () {
      var c = { STORED: 0, DUPLICATE: 0, CONFLICT: 0, REJECTED: 0 };
      SB.posEvents(Core, App.session.person).forEach(function (e) { c[ledger.write(sess(), e).result]++; });
      say(c.REJECTED ? 'err' : 'ok', '导入 7 行：新入账 ' + c.STORED + '，重复 ' + c.DUPLICATE + '，同键异值 ' + c.CONFLICT + '，拒绝 ' + c.REJECTED);
    },
    'ops-resend': function () { acts['ops-import'](); App.msg.text = '整批重送 · ' + App.msg.text; },
    'ops-alt710': function () {
      var e = SB.posEvents(Core, App.session.person)[4]; e.id = 'SIM-E5b'; e.sourceLine = 'SIM-another'; e.payload.amount = 710;
      report(ledger.write(sess(), e), '已接收另一来源的履约 710；与成交 700 同键异额，已列入待核，合计不变');
    },
    'ops-same610': function () { var e = SB.posEvents(Core, App.session.person)[0]; e.payload.amount = 610; report(ledger.write(sess(), e), ''); },
    'ops-verify': function (el) { verdict(el.getAttribute('data-key'), 'verified'); },
    'ops-return': function (el) { verdict(el.getAttribute('data-key'), 'returned'); },
    'fin-save': function () {
      var out = [];
      [['COST-BRAND', 'brand', num('ou-fin-brand')], ['COST-TRADE', 'trade', num('ou-fin-trade')], ['COST-SHOPPER', 'shopper', num('ou-fin-shopper')]].forEach(function (x) { out.push(finWrite(x[0], 'cost', { costLine: x[0], category: x[1], amount: x[2], allocationRef: null })); });
      [['BASE-W1', num('ou-fin-w1')], ['BASE-W2', num('ou-fin-w2')]].forEach(function (x) { out.push(finWrite(x[0], 'baseline', { windowRef: x[0], netSales: x[1], comparison: x[1] === null ? 'unknown' : 'eligible', financeBridgeRef: 'SIM-BRIDGE-0.8x0.5', leakage: num('ou-fin-loss') })); });
      var bad = out.filter(function (r) { return !r.ok; });
      say(bad.length ? 'err' : 'ok', bad.length ? '部分未写入：' + bad.map(function (r) { return r.reason || r.result; }).join('；') : '投入、基准与漏损已登记（核验通过）');
    },
    'fin-drop-cost': function () { report(finWrite('COST-TRADE', 'cost', function (p) { p.amount = null; }), '已撤投入原件 COST-TRADE'); },
    'fin-drop-loss': function () { report(finWrite('BASE-W1', 'baseline', function (p) { p.leakage = null; }), '已撤漏损原件'); finWrite('BASE-W2', 'baseline', function (p) { p.leakage = null; }); },
    'fin-drop-base': function () { report(finWrite('BASE-W2', 'baseline', function (p) { p.netSales = null; p.comparison = 'unknown'; }), '已撤可比基准 W2'); },
    'fin-restore': function () {
      finWrite('COST-TRADE', 'cost', function (p) { p.amount = 60; });
      finWrite('BASE-W1', 'baseline', function (p) { p.leakage = 100; p.netSales = 600; p.comparison = 'eligible'; });
      finWrite('BASE-W2', 'baseline', function (p) { p.leakage = 100; p.netSales = 700; p.comparison = 'eligible'; });
      say('ok', '原件已补回（新版本）');
    },
    'fin-fake-receipt': function () {
      report(ledger.write({ person: 'SIM-BUDGET-SVC', channel: 'ICA' }, Core.makeEvent({ id: 'SIM-RC-FAKE', sourceSystem: 'SIM-BUDGET', sourceLine: 'RC-FAKE', eventType: 'budgetReceipt', context: ctx(), actorRole: '预算端', actorPerson: 'SIM-BUDGET-SVC', payload: { machineRef: 'SIM-MACHINE', authorizationRef: 'SIM-REL', paymentRef: null, released: 180 } })), '');
    },
    'cm-draft': function () {
      var n = seq('DEC'), act = (root.document.querySelector('input[name="ou-act"]:checked') || {}).value || 'wait';
      var basis = (val('ou-cm-basis') || '').split(/[,，\s]+/).filter(Boolean);
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n + '-v1', sourceSystem: 'SIM-ICA', sourceLine: n, eventType: 'decision', context: ctx(), actorRole: '城市经理', actorPerson: App.session.person, observedAt: stamp(),
        payload: { action: act, basisRefs: basis, reason: val('ou-cm-reason') || '（未填）', nextReview: val('ou-cm-review') ? val('ou-cm-review') + 'T10:00:00+08:00' : null, authorityRef: val('ou-cm-auth') || null, state: 'submitted', requestedAmount: num('ou-cm-amount') } })), '决定已保存，待签认：' + ACT[act]);
    },
    'cm-sign': function (el) {
      var r = ledger.sign(sess(), el.getAttribute('data-line'), Core.nowIso().slice(0, 10), Number(el.getAttribute('data-ver')));
      say(r.ok ? 'ok' : 'err', r.ok ? '模拟经营签认已记录；未触发预算授权与支付' : '不能形成有效批准：' + r.reason);
    },
    'fixture': function (el) { store.set(FIX_KEY, el.getAttribute('data-fix')); say('warn', '测试夹具已切换：' + SB.FIXTURES[fixture()].label); },
    'logout': function () { App.logout(); if (App.onLogout) App.onLogout(); },
    'reset': function () { ledger.reset(); SB.seed(Core, ledger); store.del(FIX_KEY); say('ok', '本机沙箱底账已清空，原目标与原任务已重新写入'); }
  };
  function verdict(key, v) {
    var n = seq('VER');
    report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-OPSV', sourceLine: 'VER-' + key, eventType: 'delivery', context: ctx({ community: null }), actorRole: '区域销售运营', actorPerson: App.session.person, observedAt: stamp(),
      version: (ledger.current('SIM-OPSV', 'VER-' + key, 'delivery') || { version: 0 }).version + 1, previousRef: (ledger.current('SIM-OPSV', 'VER-' + key, 'delivery') || {}).id || null,
      evidence: v === 'verified' ? [{ evidenceId: 'SIM-EVID-POS', sourceSystem: 'SIM-POS', reference: key, objectId: key, window: C.period, asOf: stamp(), ownerRole: '区域销售运营', access: 'read', version: '1', verifier: App.session.person }] : [],
      payload: { taskRef: C.task, personRef: App.session.person, orderRef: key, verdict: v } })), (v === 'verified' ? '已核对 ' : '已退回补证 ') + key);
  }
  // 财务写：首次为 v1；传函数时在最新版本上修订
  function finWrite(line, type, payloadOrFn) {
    var cur = ledger.current('SIM-FIN', line, type), n = seq('FIN');
    var payload = typeof payloadOrFn === 'function' ? (function () { if (!cur) return null; var p = Core.clone(cur.payload); payloadOrFn(p); return p; })() : payloadOrFn;
    if (!payload) return { ok: false, reason: '尚未登记原行' };
    if (cur && JSON.stringify(cur.payload) === JSON.stringify(payload)) return { ok: true, result: 'DUPLICATE' };
    var ver = cur ? cur.version + 1 : 1;
    return ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + line + '-v' + ver + '-' + n, version: ver, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-FIN', sourceLine: line, eventType: type, context: ctx(), actorRole: '财务', actorPerson: App.session.person, observedAt: stamp(),
      evidence: [{ evidenceId: type === 'cost' ? 'SIM-EVID-COST' : 'SIM-EVID-BASE', sourceSystem: 'SIM-FIN', reference: line, objectId: line, window: C.period, asOf: stamp(), ownerRole: '财务', access: 'read', version: String(ver), verifier: App.session.person }], payload: payload }));
  }

  App.mount = function (el, mode) {
    App.containers.push({ el: el, mode: mode || 'module' });
    el.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!t || !App.session && t.getAttribute('data-act') !== 'logout') return;
      var f = acts[t.getAttribute('data-act')];
      if (!f) return;
      ev.preventDefault(); f(t); App.render();
    });
    App.render();
  };

  root.OUApp = App;
})(typeof window !== 'undefined' ? window : this);
