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
  }, { roster: SB.ROSTER, grants: grants, brandNames: SB.BRANDS });
  SB.seed(Core, ledger);

  var App = { ledger: ledger, session: null, tab: 'xm', host: 'module', msg: null, containers: [] };

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function L(x) { return LB[x] ? LB[x] : (x === null || x === undefined ? '—' : x); }
  function yuan(v) { return v === null || v === undefined ? 'UNKNOWN' : (v < 0 ? '−' : '') + '¥' + Math.abs(v).toLocaleString('zh-CN'); }
  function signed(v) { return v === null || v === undefined ? 'UNKNOWN' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v); }
  function seq(prefix) { ledger.state.seq++; ledger.persist(); return prefix + '-' + ledger.state.seq; }
  function ctx(over) { return Object.assign({}, C, over || {}); }
  function sess() { return App.session ? { person: App.session.person } : null; }
  function view() { return ledger.cityView(Object.assign({}, C, { at: Core.nowIso() })); }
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
    var t = ledger.taskOf(C.task), tg = ledger.targetAsOf(C.target, Core.nowIso()).effective;
    var touch = ledger.latest(function (e) { return e.eventType === 'channel'; });
    return card('原任务 · ' + esc(C.task), kv([
      ['上级目标', esc(L(C.target)) + (tg ? '（生效 ' + esc(tg.payload.effectiveAt.slice(0, 10)) + '）' : '（待补目标）')],
      ['本次要交付', esc(t ? t.payload.action : '—')],
      ['目标小区', esc(L(C.community))], ['SKU × 档期', esc(L(C.sku)) + ' × ' + esc(L(C.period))],
      ['执行人', esc(ledger.assigneesOf(C.task).join('、') || '—')], ['结果截止', esc(t && t.payload.resultDue ? t.payload.resultDue.replace('T', ' ').slice(0, 16) : '—')],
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
    var act = ledger.activityOf(AC.ref);
    var scene = act ? card('本场体验 · ' + esc(L(AC.ref)) + '（与原任务关联）', kv([['主题', esc(act.payload.theme)], ['目标品牌／卖点', esc(SB.BRANDS[act.payload.brandRef]) + ' ／ ' + esc(act.payload.sellingPoint)], ['负责人', esc(act.payload.ownerPersonRef)]]) +
      '<div class="ou-row"><label>体验人次<input id="ou-ba-visitors" type="number" value="1"></label><label>样品数量<input id="ou-ba-samples" type="number" value="0"></label><label>单位<input id="ou-ba-unit" value="份"></label></div>' +
      '<div class="ou-row"><label>自愿跟进引用（无则留空）<input id="ou-ba-consent" value=""></label><label>有效会员引用（无则留空）<input id="ou-ba-member" value=""></label></div>' +
      '<div class="ou-btns"><button class="ou-btn ghost" data-act="ba-scene-exp" id="ou-ba-scene-exp">记录本场居民选择</button><button class="ou-btn ghost" data-act="el-deliver" id="ou-ba-scene-deliver">提交本人交付（本场）</button></div>', ' id="ou-ba-scene"') + recallForm() + activityCard('read') : '';
    return taskCard() + form + saved + scene;
  }

  // ── ② 渠道负责人：落实居民实际可购买的触点 ───────────────────────────
  function panelCH() {
    var rows = ledger.latest(function (e) { return e.eventType === 'channel'; });
    return card('原门店任务 · ' + esc(L('SIM-WSC')), kv([['服务小区', esc(L(C.community))], ['原任务', esc(C.task)], ['SKU', esc(L(C.sku))]])) +
      card('落实购买触点',
        '<div class="ou-row"><label>成交渠道<select id="ou-ch-channel"><option>线下</option><option>线上</option><option>O2O</option></select></label>' +
        '<label>履约节点<select id="ou-ch-node"><option value="SIM-WSC">吴所村社区店（门店）</option><option value="SIM-O2O-HUB">O2O 前置仓（占位）</option></select></label></div>' +
        '<div id="ou-ch-entry-fields" hidden><label>居民下单路径（平台、店铺、商品入口）<input id="ou-ch-entry" maxlength="220" placeholder="平台或小程序 → 店铺 → 商品"></label>' +
        '<label><input type="checkbox" id="ou-ch-delivery"> 本次用吴所村收货地址核对过该商品可下单、可送达</label></div>' +
        '<label>店主承诺／协议引用<input id="ou-ch-agr" value="SIM-AGR-WSC-01"></label>' +
        '<div class="ou-row"><label>价盘引用<input id="ou-ch-price" value="SIM-PRICE-NJ-01"></label><label>资源兑现凭证<input id="ou-ch-proof" value=""></label></div>' +
        '<div class="ou-row"><label>可购状态<select id="ou-ch-avail"><option value="">（不填）</option><option value="available">可购</option><option value="unavailable">不可购</option><option value="unknown">未知</option></select></label><label>有效至（南京）<input id="ou-ch-valid" type="datetime-local" value=""></label></div>' +
        '<button class="ou-btn" data-act="ch-save" id="ou-ch-save">登记触点</button>' +
        '<div class="ou-note">只记录触点、承诺与兑现；不代录消费者购买（POS 由区域销售运营导入）。</div>') +
      chainCard(false) +
      card('登记门店动作（同一门店×SKU×档期）', '<div class="ou-row"><label>步骤<select id="ou-st-step"><option value="order">下单</option><option value="arrival">到货</option><option value="shelf">上架陈列</option><option value="replenish">补货</option></select></label><label>订单号<input id="ou-st-order" value="SIM-PO-WSC-01"></label></div>' +
        '<div class="ou-row"><label>数量<input id="ou-st-qty" type="number" value="24"></label><label>单位<input id="ou-st-unit" value="瓶"></label><label>发生时间（南京）<input id="ou-st-at" type="datetime-local" value="2026-11-29T10:00"></label></div>' +
        '<label>原凭证引用（订单／签收单／陈列照片）<input id="ou-st-src" value="SIM-PO-VOUCHER-01"></label>' +
        '<div class="ou-btns"><button class="ou-btn ghost" data-act="ch-store-step" id="ou-st-save">登记</button><button class="ou-btn ghost" data-act="ch-snapshot" id="ou-st-snapshot">引用巡店盘点快照（库存观察）</button></div>') +
      card('已落实触点', '<div id="ou-ch-list">' + (rows.map(function (e) {
        return '<div class="ou-line"><b>' + esc(e.context.channel) + '</b> → 履约 ' + esc(L(e.context.node)) + ' · 协议 ' + esc(e.payload.agreementRef || '待补') + ' · 价盘 ' + esc(e.payload.priceLadderRef || '待补') + ' · 兑现 ' + (e.payload.resourceProofRef ? esc(e.payload.resourceProofRef) : tag('待补', 'amber')) + '</div>';
      }).join('') || '<div class="ou-empty">尚未登记</div>') + '</div>');
  }

  function selectPurchaseEntry() {
    var box = document.getElementById('ou-ch-entry-fields');
    if (!box) return;
    var channel = val('ou-ch-channel'), node = val('ou-ch-node');
    box.hidden = channel === '线下';
    var route = ledger.current('SIM-ICA', 'CH-' + channel + '-' + node, 'channel');
    document.getElementById('ou-ch-entry').value = route && route.payload.purchaseEntry || '';
    document.getElementById('ou-ch-delivery').checked = false;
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
    var cv = view(), p = cv.pos, v = ledger.verifiedLines(), cf = cv.conflicts;
    var lines = p.lines.map(function (l) {
      var st = l.kind === 'refund' ? tag('退款冲减 ' + esc(l.original), 'amber') : v[l.key] === 'verified' ? tag('已核', 'green') : v[l.key] === 'returned' ? tag('退回补证', 'red') : tag('待核', 'amber');
      var btn = l.kind === 'sale' && v[l.key] !== 'verified' ? ' <button class="ou-mini" data-act="ops-verify" data-key="' + esc(l.key) + '">核对</button><button class="ou-mini ghost" data-act="ops-return" data-key="' + esc(l.key) + '">退回</button>' : '';
      return '<tr><td>' + esc(l.key.replace('SIM-TX-', '')) + '</td><td>' + esc(l.day.slice(5)) + '</td><td>' + esc(l.channel) + '</td><td>' + esc(L(l.area)) + '</td><td class="num">' + yuan(l.amount) + '</td><td>' + st + btn + '</td></tr>';
    }).join('');
    var ful = p.fulfils.map(function (f) { return '<div class="ou-line">履约 ' + esc(f.key.replace('SIM-TX-', '')) + ' ' + yuan(f.amount) + ' @ ' + esc(L(f.node)) + ' → ' + (f.countedWith ? '与成交同一交易键，只计一次' : tag('无对应成交，待核', 'amber')) + '</div>'; }).join('');
    return card('待核清单 · POS 导入', '<div class="ou-btns"><button class="ou-btn" data-act="ops-import" id="ou-ops-import">导入 POS 样例（04 七行）</button>' +
      '<button class="ou-btn ghost" data-act="ops-resend" id="ou-ops-resend">整批重送</button></div>' +
      '<div class="ou-btns"><button class="ou-mini ghost" data-act="ops-alt710" id="ou-ops-alt710">注入：同交易键履约报 710</button><button class="ou-mini ghost" data-act="ops-same610" id="ou-ops-same610">注入：同来源行改报 610</button>' +
      '<button class="ou-mini ghost" data-act="ops-c02" id="ou-ops-c02">注入：同一成交又被另一小区报</button><button class="ou-mini ghost" data-act="ops-xrefund" id="ou-ops-xrefund">注入：跨档退款 50（12-03 指回 S4）</button></div>') +
      card('小区归属与城市合计（本档 ' + esc(L(C.period)) + '）', posSummary(p) + nodeRows(p) + '<div class="ou-note">日合计 = 小区归属合计 = 城市合计；待归属余额单列，不猜测匹配。同一门店服务多个小区，城市只按原单行计一次。</div>', ' id="ou-pos-summary"') +
      (p.otherPeriods.length ? card('其他档期（按实际退款期冲减）', '<div id="ou-other-periods">' + p.otherPeriods.map(function (l) { return '<div class="ou-line">' + esc(l.period) + ' · ' + esc(l.day) + ' · ' + esc(l.key.replace('SIM-TX-', '')) + ' ' + yuan(l.amount) + (l.original ? ' → 指回原成交 ' + esc(l.original) + '（' + esc(l.originalPeriod) + ' ' + esc(l.originalDay) + '，归属 ' + esc(L(l.area)) + '）' : '') + '</div>'; }).join('') + '</div>') : '') +
      deliveryCard() + (ledger.activityOf(AC.ref) ? activityCard('ops') : '') + chainCard(true) + staffCard(true) +
      card('原单行（成交与退款）', p.lines.length ? '<table class="ou-tbl" id="ou-pos-table"><tr><th>交易键</th><th>有效日</th><th>渠道</th><th>归属</th><th>金额</th><th>核验</th></tr>' + lines + '</table>' + ful : '<div class="ou-empty">尚未导入</div>') +
      card('冲突与待核（' + cf.length + '）', '<div id="ou-conflicts">' + (cf.map(function (c) { return '<div class="ou-line">' + tag('待核', 'red') + ' ' + esc(c.key) + (c.kind === '归属冲突' ? '（归属冲突）：已接收 ' + esc(c.old) + '，新报 ' + esc(c.incoming) + '（金额只计一次，归属待核）' : '：已接收 ' + yuan(c.old) + '，新报 ' + yuan(c.incoming) + '（保留已接收值）') + '</div>'; }).join('') || '<div class="ou-empty">无</div>') + '</div>');
  }

  // ── ④ 财务：投入、漏损、可比基准与增量贡献 ────────────────────────────
  var STEP_LABEL = { order: '下单', arrival: '到货', inventory: '库存观察', shelf: '上架陈列', replenish: '补货' };
  var WHERE = { backroom: '后仓（货架缺货）', shelf: '货架', none: '无货' };
  var STORE_MAP = { 'SIM-WSC': 'SH_GT_CVS_001' };  // 门店ID 映射（ASSUMPTION，主数据未接）
  function chainCard(withVerify) {
    var ch = ledger.storeChain(C);
    var rows = ['order', 'arrival', 'inventory', 'shelf', 'replenish'].map(function (k) {
      var st = ch.steps[k], e = st.last;
      var t = st.state === 'verified' ? tag('已核', 'green') : st.state === 'claimed' ? tag('待核', 'amber') : tag('无记录', '');
      var btn = withVerify && st.state === 'claimed' ? ' <button class="ou-mini" data-act="ops-store-verify" data-line="' + esc(e.sourceLine) + '">核实</button>' : '';
      return '<tr data-step="' + k + '"><td>' + STEP_LABEL[k] + '</td><td>' + t + btn + '</td><td>' + (e ? esc((e.payload.quantity === null ? '' : e.payload.quantity + (e.payload.unit || '')) + (e.payload.location ? ' ' + (WHERE[e.payload.location] || e.payload.location) : '')) : '') + '</td><td class="ou-sub">' + (e ? esc(e.payload.sourceRef) : '') + '</td></tr>';
    }).join('');
    return card('门店链 · ' + esc(L('SIM-WSC')) + ' × ' + esc(L(C.sku)) + ' × ' + esc(L(C.period)),
      '<table class="ou-tbl" id="ou-chain"><tr><th>步骤</th><th>状态</th><th>数量／位置</th><th>原凭证</th></tr>' + rows + '</table>' +
      kv([['货在哪', ch.where ? esc(WHERE[ch.where] || ch.where) : 'UNKNOWN（无库存观察）', 'ou-chain-where'], ['已核实到', ch.verifiedUpTo ? STEP_LABEL[ch.verifiedUpTo] : '—', 'ou-chain-upto'],
        ['下一步', esc(ch.next.what) + '｜' + esc(ch.next.role), 'ou-chain-next'], ['引用 POS 原行（本店本档）', ch.posLines.length + ' 行，净销 ' + yuan(ch.posNet), 'ou-chain-pos'],
        ['进货／到货数量（不计净销）', ch.quantities.ordered + '／' + ch.quantities.arrived, 'ou-chain-qty']]) +
      '<div class="ou-note">下单只证明已下单；有库存仍要看货在后仓还是已上架。库存观察可直接引用巡店盘点快照（有货、上架开关），不要求一线重填。</div>', ' id="ou-chain-card"');
  }
  function staffCard(withForm) {
    var sv = ledger.staffView(C.task);
    var ppl = sv.people.map(function (x) { return '<div class="ou-line">' + esc(x.person) + ' · ' + x.shifts.length + ' 人次 · ' + (x.hoursKnown ? x.hours + ' 小时' : '已知 ' + x.hours + ' 小时（有班次缺工时）') + ' · 本人交付：' + esc(x.delivery) + '</div>'; }).join('');
    var ov = sv.overlaps.map(function (o) { return '<div class="ou-line">' + tag('待核', 'red') + ' ' + esc(o.person) + ' 班次 ' + esc(o.shift) + ' 与 ' + esc(o.overlapsWith) + ' 时段重叠，不重复累计</div>'; }).join('');
    var form = withForm ? '<div class="ou-row"><label>人员<select id="ou-sh-person">' + ledger.assigneesOf(C.task).map(function (p) { return '<option>' + esc(p) + '</option>'; }).join('') + '</select></label><label>活动／班次编号<input id="ou-sh-ref" value="SH-BA01-1201"></label></div>' +
      '<div class="ou-row"><label>进店（南京时间）<input id="ou-sh-start" type="datetime-local" value="2026-12-01T10:00"></label><label>离店<input id="ou-sh-end" type="datetime-local" value="2026-12-01T13:00"></label></div>' +
      '<label>原记录引用（班次表／活动签到）<input id="ou-sh-src" value="SIM-SHIFT-SHEET"></label><button class="ou-btn ghost" data-act="ops-shift" id="ou-sh-save">登记班次</button>' : '';
    return card('实际用人 · 原任务 ' + esc(C.task), kv([['员工数', String(sv.employees), 'ou-staff-emp'], ['人次', String(sv.visits), 'ou-staff-visits'], ['实际工时', sv.hours === null ? '已知 ' + sv.knownHours + ' 小时（待核）' : sv.hours + ' 小时', 'ou-staff-hours']]) +
      '<div id="ou-staff-people">' + ppl + '</div><div id="ou-staff-overlaps">' + ov + '</div>' + form +
      '<div class="ou-note">按原任务与人员编号汇总；同一人多项交付只算一名员工；同一工作时段不重复累计。</div>', ' id="ou-staff-card"');
  }
  function laborCard(withForm) {
    var lv = ledger.laborView(C);
    var body = lv.map(function (x) { return kv([['人工费用行', esc(x.line)], ['处理', esc(x.state), 'ou-labor-state'], ['计入投入', yuan(x.counted), 'ou-labor-counted']]) +
      '<div class="ou-sub" id="ou-labor-history">' + x.history.map(function (h) { return 'v' + h.version + ' ' + h.treatment + (h.amount === null ? '' : ' ' + yuan(h.amount)) + (h.reason ? '（' + esc(h.reason) + '）' : ''); }).join(' → ') + '</div>'; }).join('') || '<div class="ou-empty">尚未登记人工费用处理</div>';
    var form = withForm ? '<div class="ou-btns"><button class="ou-mini ghost" data-act="fin-labor-included" id="ou-labor-included">登记：外包费已含人工（COST-SHOPPER）</button></div>' +
      '<div class="ou-row"><label>独立人工费（元）<input id="ou-labor-amount" type="number" value="120"></label><label>更正原因<input id="ou-labor-reason" value="外包合同不含驻店人工，另有劳务费凭证"></label></div>' +
      '<div class="ou-btns"><button class="ou-mini ghost" data-act="fin-labor-separate" id="ou-labor-separate">更正为另行发生（凭证待核）</button><button class="ou-mini" data-act="fin-labor-verify" id="ou-labor-verify">核验劳务费凭证</button></div>' : '';
    return card('人力成本（引用原费用凭证）', body + form + '<div class="ou-note">已包含：只展示人数与工时，不另计；另行发生：须有已核凭证才计入，且只计一次；更正保留原记录与原因。</div>', ' id="ou-labor-card"');
  }
  function candidateCard(adv) {
    var nc = adv || adviceNow(), cv = view();
    return card('门店可购与实际用人 · 下一档候选', kv([
      ['门店缺口', nc.store.next.what.indexOf('维持陈列') === 0 ? '无（已核实到上架陈列）' : esc(nc.store.next.what) + '｜' + esc(nc.store.next.role), 'ou-cand-store'],
      ['货在哪', nc.store.where ? esc(WHERE[nc.store.where]) : 'UNKNOWN', 'ou-cand-where'],
      ['实际用人', nc.staff.employees + ' 名员工 · ' + nc.staff.visits + ' 人次 · ' + (nc.staff.hours === null ? '已知 ' + nc.staff.knownHours : nc.staff.hours) + ' 小时', 'ou-cand-staff'],
      ['已核成本', yuan(cv.finance.cost) + (nc.labor.length ? '（人工：' + esc(nc.labor.map(function (x) { return x.state; }).join('、')) + '）' : ''), 'ou-cand-cost']
    ]) + adviceItems(nc, 'ou-cand-pending') +
      '<div class="ou-notice amber" id="ou-cand-action">投资建议：' + esc(nc.notice) + '（对应「' + esc(Core.ACTION_LABEL[nc.action]) + '」）</div>', ' id="ou-cand-card"');
  }
  var AC = SB.ACTIVITY, RES = { recalled: '回忆出', notRecalled: '未回忆出', UNKNOWN: 'UNKNOWN' };
  var STATE13 = { assigned: '已分派（待接单）', accepted: '已接单', submitted: '已提交（待核）', verified: '已核', returned: '退回修订' };
  function aView() { return ledger.activityView(AC.ref, Core.nowIso()); }
  function activityCard(mode) {   // mode: owner／ops／read
    var v = aView(), a = v.activity;
    var head = a ? kv([['团队', esc(AC.team)], ['唯一 A（负责人）', esc(v.owner)], ['主题', esc(a.payload.theme)], ['目标品牌', esc(SB.BRANDS[a.payload.brandRef] || a.payload.brandRef)], ['目标卖点', esc(a.payload.sellingPoint)],
      ['地点／时间', esc(L(a.payload.placeRef)) + ' · ' + esc(a.payload.scheduledAt.replace('T', ' ').slice(0, 16))], ['现场售卖', v.saleOpen ? '已开启（模拟授权 ' + esc(a.payload.sandboxSaleApprovalRef) + '）' : '关闭（默认）', 'ou-act-sale']]) : '<div class="ou-empty">尚未接单</div>';
    var st = kv([['场次状态', STATE13[v.state] || v.state, 'ou-act-state'], ['场次完成', v.completed ? '完成（已核交付推导）' : '未完成', 'ou-act-done']]);
    var dl = '<div id="ou-act-deliveries">' + (v.deliveries.map(function (d) {
      var t = d.verdict === 'verified' ? tag('已核', 'green') : d.verdict === 'returned' ? tag('退回', 'red') : tag('待核', 'amber');
      var b = mode === 'ops' && d.verdict === 'submitted' ? ' <button class="ou-mini" data-act="el-verify" data-p="' + esc(d.person) + '" data-v="verified">核验</button><button class="ou-mini ghost" data-act="el-verify" data-p="' + esc(d.person) + '" data-v="returned">退回</button>' : '';
      return '<div class="ou-line" data-person="' + esc(d.person) + '">' + esc(d.person) + '（' + esc(d.role || '') + '）本人交付 ' + t + b + '</div>';
    }).join('') || '<div class="ou-empty">尚无交付</div>') + '</div>';
    var av = '<div id="ou-act-avail">' + (v.availability.map(function (x) { return '<div class="ou-line">' + esc(x.channel) + ' → ' + esc(L(x.node)) + '：<b>' + esc(x.status) + '</b>' + (x.validUntil ? ' · 有效至 ' + esc(x.validUntil.slice(0, 16).replace('T', ' ')) : '') + ' · 观察 ' + esc((x.observedAt || '').slice(0, 16).replace('T', ' ')) + '</div>'; }).join('') || '<div class="ou-empty">渠道负责人尚未确认可购</div>') + '</div>';
    var rc = '<div id="ou-act-recall">' + (v.recall.map(function (r) {
      var b = mode === 'ops' && !r.withdrawn ? (r.verified ? '' : ' <button class="ou-mini" data-act="el-recall-verify" data-line="' + esc(r.line) + '">核验</button>') + ' <button class="ou-mini ghost" data-act="el-recall-withdraw" data-line="' + esc(r.line) + '">撤回</button>' : '';
      return '<div class="ou-line" data-line="' + esc(r.line) + '">' + esc(r.respondent) + ' · ' + (r.stage === 'onSiteUnaided' ? '当场无提示' : '约定复访') + (r.stage === 'followUp' ? '（约定 ' + esc((r.plannedAt || '').slice(5, 16).replace('T', ' ')) + '；实际 ' + (r.actualAt ? esc(r.actualAt.slice(5, 16).replace('T', ' ')) + '，' + (r.promptMode === 'aided' ? '提示后' : '无提示') : '未复访') + '）' : '') +
        '：品牌 <b>' + RES[r.brandResult] + '</b>，卖点 <b>' + RES[r.pointResult] + '</b> ' + (r.withdrawn ? tag('已撤回', 'red') : r.verified ? tag('已核', 'green') : tag('待核', 'amber')) + ' <span class="ou-sub">v' + r.version + '（' + r.history + ' 版）</span>' + b + '</div>';
    }).join('') || '<div class="ou-empty">尚无反馈</div>') + '</div>';
    var c = v.choices, u = function (x) { return x === null ? 'UNKNOWN' : x; };
    var ch = kv([['体验人次', String(u(c.visitors)), 'ou-act-visitors'], ['样品', c.samples === null ? 'UNKNOWN' : c.samples + (c.sampleUnit || ''), 'ou-act-samples'], ['自愿跟进', String(c.consents), 'ou-act-consents'], ['入会', String(c.members), 'ou-act-members']]);
    var at = '<div id="ou-act-attr">' + (v.attribution.map(function (x) {
      var b = mode === 'ops' ? (x.state !== 'verified' ? ' <button class="ou-mini" data-act="el-attr" data-v="verified" data-key="' + esc(x.key) + '">核定</button>' : '') + (x.state === 'verified' ? ' <button class="ou-mini ghost" data-act="el-attr" data-v="withdrawn" data-key="' + esc(x.key) + '">撤证</button>' : '') : '';
      return '<div class="ou-line">' + esc(x.key.replace('SIM-TX-', '')) + ' · 原行净额 ' + yuan(x.net) + ' · ' + (x.state === 'verified' ? tag('已核归属', 'green') : tag(esc(x.state), 'amber')) + ' · 依据 ' + esc(x.proof) + ' <span class="ou-sub">（' + x.versions + ' 版）</span>' + b + (x.laterRefunds && x.laterRefunds.length ? '<br><span class="ou-sub">其他档期退款轨迹：' + x.laterRefunds.map(function (r) { return esc(r.period) + ' ' + esc(r.day) + ' ' + yuan(r.amount); }).join('；') + '（按实际退款期冲减）</span>' : '') + '</div>';
    }).join('') || '<div class="ou-empty">尚无归属关联</div>') + '</div>' + kv([['本场已核归属', yuan(v.attributedVerified), 'ou-act-attributed'], ['O2O 渠道净销（只读引用）', yuan(ledger.channelNet('O2O', C.period)), 'ou-act-channel']]) +
      '<div class="ou-note">活动归属只读引用 POS 原行，不能直接作为企业净增量；净增量仍由财务按原口径核。</div>';
    var sl = v.onsiteSales.length ? '<div id="ou-act-sales">' + v.onsiteSales.map(function (x) { return '<div class="ou-line">' + esc(x.key) + ' ' + yuan(x.amount) + ' · ' + esc(x.by) + ' · 授权 ' + esc(x.approvalRef) + ' · ' + esc(x.state) + '</div>'; }).join('') + '</div>' : '';
    return card('本场体验 · ' + esc(L(AC.ref)), head + st + '<div class="ou-h" style="margin-top:8px">各岗本人交付</div>' + dl + '<div class="ou-h" style="margin-top:8px">居民在哪里买得到</div>' + av +
      '<div class="ou-h" style="margin-top:8px">品牌与卖点记忆（居民本人回答）</div>' + rc + '<div class="ou-h" style="margin-top:8px">居民选择（与销售分开）</div>' + ch +
      '<div class="ou-h" style="margin-top:8px">活动归属</div>' + at + (sl ? '<div class="ou-h" style="margin-top:8px">现场售卖（模拟）</div>' + sl : '') +
      '<div class="ou-note">完成条件：实际交付已提交并经区域销售运营核对；允许全场无购买、无入会、无反馈。活动完成或回忆成功均不触发投资签认。</div>', ' id="ou-act-card"');
  }
  function recallForm() {
    return card('记录居民反馈（先问记得哪个品牌、什么特点，再匹配）', '<div class="ou-row"><label>受访者匿名编号<input id="ou-rc-resp" value="R-001"></label><label>阶段<select id="ou-rc-stage"><option value="onSiteUnaided">当场无提示</option><option value="followUp">约定复访</option></select></label><label>提示方式<select id="ou-rc-prompt"><option value="unaided">无提示</option><option value="aided">提示后</option></select></label></div>' +
      '<div class="ou-row"><label>品牌回答<select id="ou-rc-banswer"><option value="named">说出品牌名</option><option value="unnamed">只说记得品牌、未说名称</option><option value="cannotRecall">明确想不起</option><option value="refused">拒答</option><option value="none">未回答</option></select></label><label>居民说出的品牌名<input id="ou-rc-brand" value="' + esc(SB.BRANDS[AC.brandRef]) + '"></label></div>' +
      '<div class="ou-row"><label>卖点回答<select id="ou-rc-panswer"><option value="cannotRecall">明确想不起</option><option value="named">说出特点</option><option value="refused">拒答</option><option value="none">未回答</option></select></label><label>居民说出的特点<input id="ou-rc-point" value=""></label></div>' +
      '<div class="ou-row"><label>约定复访（南京）<input id="ou-rc-planned" type="datetime-local" value=""></label><label>实际时间（未复访留空）<input id="ou-rc-actual" type="datetime-local" value="2026-12-01T11:05"></label></div>' +
      '<label>依据（录音／问卷编号）<input id="ou-rc-proof" value="SIM-AUDIO-R001"></label><button class="ou-btn ghost" data-act="el-recall" id="ou-rc-save">保存反馈</button>' +
      '<div class="ou-note">只记居民本人回答；销售人员讲过的不能当作回答。拒答、未复访、空缺为 UNKNOWN；明确说想不起才记「未回忆出」。只传匿名编号。</div>', ' id="ou-rc-form"');
  }

  // ── 消体负责人 ──
  function panelEL() {
    var a = ledger.activityOf(AC.ref), t = ledger.tasksOf(C.task).find(function (x) { return x.payload.assignee === App.session.person; });
    var task = card('原任务 · ' + esc(C.task) + '（分派给本人）', kv([['本人任务', esc(t ? t.payload.action : '未分派')], ['上级目标', esc(L(C.target))], ['小区 × SKU × 档期', esc(L(C.community)) + ' × ' + esc(L(C.sku)) + ' × ' + esc(L(C.period))], ['结果截止', esc(t && t.payload.resultDue ? t.payload.resultDue.slice(0, 16).replace('T', ' ') : '—')]]), ' id="ou-el-task"');
    var accept = a ? '' : card('本场体验 · 接单与设计', '<label>主题<input id="ou-el-theme" value="' + esc(AC.theme) + '"></label>' +
      '<div class="ou-row"><label>目标品牌<select id="ou-el-brand">' + Object.keys(SB.BRANDS).map(function (k) { return '<option value="' + esc(k) + '">' + esc(SB.BRANDS[k]) + '</option>'; }).join('') + '</select></label><label>目标卖点<input id="ou-el-point" value="' + esc(AC.sellingPoint) + '"></label></div>' +
      '<div class="ou-row"><label>地点<input id="ou-el-place" value="' + esc(AC.placeRef) + '"></label><label>时间（南京）<input id="ou-el-at" type="datetime-local" value="2026-12-01T10:00"></label></div>' +
      '<button class="ou-btn" data-act="el-accept" id="ou-el-accept">接单</button>');
    var acts = a ? card('本场操作', '<div class="ou-btns"><button class="ou-btn ghost" data-act="el-deliver" id="ou-el-deliver">提交本人交付（组织记录）</button></div>' +
      '<div class="ou-row"><label>提议活动归属（交易键）<input id="ou-el-attr-key" value="SIM-TX-NJ-S4"></label><label>关联依据<input id="ou-el-attr-proof" value="SIM-COUPON-ACT01（本场专属入口券码）"></label></div><button class="ou-mini ghost" data-act="el-attr-propose" id="ou-el-attr">提议关联（待运营核定）</button>' +
      '<div class="ou-h" style="margin-top:10px">现场售卖（默认关闭；逐笔按授权校验）</div><div class="ou-row"><label>模拟授权编号<input id="ou-el-appr" value="SIM-SALE-AUTH-OK"></label><label>金额<input id="ou-el-amt" type="number" value="25"></label></div>' +
      '<div class="ou-row"><label>地点<input id="ou-el-splace" value="' + esc(AC.placeRef) + '"></label><label>交易时间（南京）<input id="ou-el-sold" type="datetime-local" value="2026-12-01T11:30"></label></div>' +
      '<div class="ou-btns"><button class="ou-mini ghost" data-act="el-open-sale" id="ou-el-open">本场引用此授权开启</button><button class="ou-mini" data-act="el-sale" id="ou-el-sale">记录一笔模拟交易</button></div>' +
      '<div class="ou-note">负责人不能核验本人交付，也不能核定归属；不写 POS、放款或投资决定。</div>') + recallForm() : '';
    return task + accept + activityCard('owner') + acts;
  }
  // ── 业务授权管理岗 ──
  function panelAUTHZ() {
    var list = ledger.latest(function (e) { return e.eventType === 'saleApproval'; });
    return card('现场售卖 · 模拟授权登记（ASSUMPTION；真实授权来源 UNKNOWN）', '<div class="ou-row"><label>授权编号<input id="ou-az-ref" value="SIM-SALE-AUTH-OK"></label><label>场次<input id="ou-az-act" value="' + esc(AC.ref) + '"></label></div>' +
      '<div class="ou-row"><label>地点<input id="ou-az-place" value="' + esc(AC.placeRef) + '"></label><label>SKU<input id="ou-az-sku" value="NJ-01"></label><label>有权岗位（逗号分隔）<input id="ou-az-roles" value="消体负责人,美顾"></label></div>' +
      '<div class="ou-row"><label>签发时间<input id="ou-az-issued" type="datetime-local" value="2026-11-30T18:00"></label><label>生效<input id="ou-az-from" type="datetime-local" value="2026-12-01T09:00"></label><label>失效<input id="ou-az-to" type="datetime-local" value="2026-12-01T17:00"></label></div>' +
      '<label>授权来源<input id="ou-az-src" value="SIM-授权来源（ASSUMPTION；真实来源 UNKNOWN）"></label><button class="ou-btn ghost" data-act="az-save" id="ou-az-save">登记</button>') +
      card('已登记授权', '<div id="ou-az-list">' + (list.map(function (e) { var p = e.payload; return '<div class="ou-line" data-appr="' + esc(p.approvalRef) + '"><b>' + esc(p.approvalRef) + '</b> · ' + esc(p.activityRef) + ' · ' + esc(p.placeRef) + ' · ' + esc(p.sku) + ' · 签发 ' + esc(p.issuedAt.slice(5, 16).replace('T', ' ')) + ' · 有效 ' + esc(p.validFrom.slice(5, 16).replace('T', ' ')) + '～' + esc(p.validTo.slice(11, 16)) + ' · ' + (p.revoked ? tag('已撤销', 'red') : tag('有效', 'green') + ' <button class="ou-mini ghost" data-act="az-revoke" data-ref="' + esc(p.approvalRef) + '">撤销</button>') + '</div>'; }).join('') || '<div class="ou-empty">无</div>') + '</div>');
  }
  function nodeRows(p) {
    var n = p.nodes || {};
    return Object.keys(n).map(function (k) {
      var cm = n[k].communities, ks = Object.keys(cm);
      return '<div class="ou-note" id="ou-node-' + esc(k) + '">门店 ' + esc(L(k)) + ' 服务 ' + ks.length + ' 个归属：' + ks.map(function (c) { return esc(L(c)) + ' ' + yuan(cm[c]); }).join('，') + '；门店合计 ' + yuan(n[k].city) + '（全部档期）</div>';
    }).join('');
  }
  function deliveryCard() {
    var d = ledger.deliveryView(C.task);
    return card('多人交付（分别核验；销售只汇总一次）', '<div id="ou-deliveries">' + d.map(function (x) {
      var st = x.verdict === 'verified' ? tag('交付已核', 'green') : x.verdict === 'returned' ? tag('交付退回', 'red') : x.verdict === 'submitted' ? tag('已提交待核', 'amber') : tag('未提交', '');
      var btn = x.verdict === 'submitted' ? ' <button class="ou-mini" data-act="ops-verp" data-p="' + esc(x.person) + '" data-v="verified">核验交付</button><button class="ou-mini ghost" data-act="ops-verp" data-p="' + esc(x.person) + '" data-v="returned">退回</button>' : '';
      return '<div class="ou-line" data-person="' + esc(x.person) + '">' + esc(x.person) + ' ' + st + btn + '</div>';
    }).join('') + '</div>');
  }
  // v0.2：本档费用归属（份额）。份额引用原费用行，只作归属；店别凭证须对象＝受益门店、期间＝本档
  var SHARE_NODES = [['SIM-WSC', '吴所村社区店'], ['SIM-TEST-STORE-B', '测试乙店（仅测试）'], ['SIM-O2O-HUB', '前置仓（O2O）']];
  function shareCard() {
    var shares = [];
    ['COST-BRAND', 'COST-TRADE', 'COST-SHOPPER'].forEach(function (l) { ledger.allocationView(l).shares.forEach(function (x) { x.parent = l; shares.push(x); }); });
    var opt = function (arr) { return arr.map(function (x) { return '<option value="' + esc(x[0]) + '">' + esc(x[1]) + '</option>'; }).join(''); };
    var list = shares.map(function (x) {
      return '<div class="ou-line" data-share="' + esc(x.line) + '">' + esc(x.line) + ' · ' + esc(x.parent) + ' · ' + esc(L(x.node)) + ' · ' + esc(x.channel || '线下') + ' · ' + esc(x.purpose || '用途待核') + ' · ' + (x.amount === null ? tag('金额待核', 'red') : yuan(x.amount)) + ' · ' + esc(x.label) + ' · v' + x.version +
        ' <button class="ou-mini ghost" data-act="fin-share-withdraw" data-line="' + esc(x.line) + '">撤回店别证明</button> <button class="ou-mini ghost" data-act="fin-share-unknown" data-line="' + esc(x.line) + '">金额改为未知</button></div>';
    }).join('');
    return card('本档费用归属（份额 · 财务核验）',
      '<div class="ou-row"><label>原费用行<select id="ou-sh-parent">' + opt([['COST-TRADE', 'Trade（COST-TRADE）'], ['COST-BRAND', 'Brand（COST-BRAND）'], ['COST-SHOPPER', 'Shopper（COST-SHOPPER）']]) + '</select></label>' +
      '<label>受益门店<select id="ou-sh-node">' + opt(SHARE_NODES) + '</select></label></div>' +
      '<div class="ou-row"><label>渠道<select id="ou-sh-channel">' + opt([['线下', '线下（到店）'], ['O2O', 'O2O']]) + '</select></label>' +
      '<label>用途<select id="ou-sh-purpose">' + opt([['陈列', '陈列'], ['进货', '进货'], ['动销', '动销']]) + '</select></label></div>' +
      '<div class="ou-row"><label>份额金额<input id="ou-sh-amount" type="number" value="20"></label>' +
      '<label>付款方<select id="ou-sh-payer">' + opt([['公司', '公司'], ['零售商', '零售商'], ['其他', '其他'], ['待核', '待核']]) + '</select></label></div>' +
      '<label>店别凭证编号（对象＝该门店、期间＝本档）<input id="ou-sh-proof" value="SIM-陈列费凭证-WSC-01"></label>' +
      '<button class="ou-btn" data-act="fin-share-save" id="ou-sh-save">登记份额（核验通过）</button>' +
      '<div class="ou-note">原费用只计一次；份额只标归属。份额合计超过原费用时写入退回。</div>' +
      (list || '<div class="ou-empty">尚无份额</div>'));
  }
  function shareWrite(line, build) {
    var cur = ledger.current('SIM-FIN', line, 'cost'), n = seq('SH'), ver = cur ? cur.version + 1 : 1;
    var x = build(cur);
    if (!x) return { ok: false, reason: '尚未登记原行' };
    return ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + line + '-v' + ver + '-' + n, version: ver, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-FIN', sourceLine: line, eventType: 'cost',
      context: ctx({ node: x.node, channel: x.channel }), actorRole: '财务', actorPerson: App.session.person, observedAt: stamp(), evidence: x.evidence, payload: x.payload }));
  }
  function allocCard() {
    var v = ledger.allocationView('SHARED-DISPLAY-WSC'), lv = ledger.allocationView('SHARED-DISPLAY-WSC', { basis: 'legacy' });
    var legacy = Object.keys(v.legacyDeclared || {}).map(function (k) { return ['历史申报 ' + esc(L(k)), yuan(v.legacyDeclared[k]) + ' ' + tag('待核', 'red')]; });
    return card('共享陈列费分摊（下一档 SIM-D3-D4）', (v.original ? kv([['原费用', yuan(v.total), 'ou-alloc-total']].concat(Object.keys(v.allocated).map(function (k) { return ['已核分摊 ' + esc(L(k)), yuan(v.allocated[k])]; })).concat(legacy).concat([
        ['待归属余额（当前经营口径）', yuan(v.unallocated), 'ou-alloc-rest'], ['已核归属＋余额', yuan(v.allocatedSum + (v.unallocated || 0)), 'ou-alloc-sum'], ['状态', esc(v.state), 'ou-alloc-state'],
        ['已提交份额证据齐／原费用已分完', (v.evidenceComplete ? '是' : '否') + '／' + (v.fullyAllocated ? '是' : '否'), 'ou-alloc-flags'],
        ['旧口径（历史申报计入）', '分摊 ' + yuan(lv.allocatedSum) + '，余额 ' + yuan(lv.unallocated), 'ou-alloc-legacy']])) : '<div class="ou-empty">尚未登记</div>') +
      '<button class="ou-mini ghost" data-act="fin-alloc" id="ou-fin-alloc">登记样例：原费用 300，吴所村 120、NJ-C02 90</button><div class="ou-note">共享原费用只计一次；份额只标归属。旧样例的两条分摊行没有归属依据，当前列为历史申报／待核，旧口径另行显示。下一档样例，不影响本档决定。</div>', ' id="ou-alloc"');
  }
  function panelFIN() {
    var cv = view(), fi = cv.finance, a = cv.assessment;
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
      card('原件与版本', costRows + baseRows || '<div class="ou-empty">尚未登记</div>') + shareCard() + allocCard() + laborCard(true) + trailCard() +
      card('预算回执通道测试', '<button class="ou-mini ghost" data-act="fin-fake-receipt" id="ou-fake-receipt">测试：业务端冒写预算回执</button><div class="ou-note">只有经认证的预算端通道（SIM-BUDGET）能写回执。</div>');
  }
  function adviceItems(adv, id) {
    if (!adv.items.length) return '<div class="ou-missing" id="' + id + '"><div>无待核项</div></div>';
    return '<div class="ou-missing" id="' + id + '">' + adv.items.map(function (m) {
      return '<div>' + (m.material ? tag('影响建议', 'red') : tag('不改变建议', '')) + ' 待核：' + esc(m.what) + ' → <b>' + esc(m.role) + '</b><br><span class="ou-sub">' + esc(m.effect) + '</span></div>';
    }).join('') + '</div>';
  }
  function adviceNow() { return ledger.investmentAdvice(Object.assign({}, C, { at: Core.nowIso() })); }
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
  function materialTrace(finance, pending) {
    var shopper = finance.costs.filter(e => e.payload.category === 'shopper');
    var docs = [];
    shopper.forEach(row => row.evidence.forEach(ref => {
      if (ref.sourceSystem === 'SIM-费用原件') {
        var doc = ledger.snapshot(ref.evidenceId);
        if (doc) docs.push(doc);
      }
    }));
    if (pending) docs.push(pending);
    if (!docs.length) return '';
    var total = shopper.some(e=>e.payload.amount === null) ? null : shopper.reduce((n,row)=>n+row.payload.amount,0);
    var body = docs.map(doc => {
      var result = MaterialTrial.inspect(ledger,C,doc), stock = doc.stock;
      var status = { included:'已含在原费用', extra:'另行发生', pending:'费用待核' }[result.treatment];
      return kv([['场次／任务',esc(doc.activity)+' / '+esc(C.task)],
        ['L5 计划行',doc.plan ? esc(doc.plan.line)+' · '+esc(doc.plan.qty)+esc(doc.plan.unit) : 'UNKNOWN'],
        ['物料／领退存凭证',esc(doc.item)+' / '+esc(stock.line)],
        ['领用／退回／留存／损耗', [stock.issue,stock.returned,stock.balance,stock.loss].map(esc).join(' / ')+' '+esc(stock.unit)],
        ['试吃实耗',esc(result.used)+esc(stock.unit)],['费用处理',status],
        ['公司承担的物料金额',yuan(result.amount)],['费用凭证行',doc.proof ? esc(doc.proof.line) : 'UNKNOWN'],
        ['原 Shopper 费用行', 'COST-SHOPPER'],
        ['本档最终投入',pending?'UNKNOWN（等待财务核对费用原件）':yuan(finance.cost)]]);
    }).join('');
    return '<details class="ou-card" id="wsc-material-detail"><summary>Shopper 已登记 '+yuan(total)+' · 查看试吃物料</summary>'+body+'</details>';
  }
  function panelCM() {
    var pendingMaterial = ledger.snapshot('SIM-WSC-MATERIAL-PENDING');
    var cv = view(), adv = adviceNow(), a = { notice: adv.notice, gain: adv.gain, line: adv.line }, p = cv.pos;
    var ev = ledger.verifiedEvidence().filter(function (x, i, arr) { return arr.indexOf(x) === i; });
    var grant = grants()[0], sug = adv.action;
    var head = '<div class="ou-crumb">' + esc(L(C.target)) + ' → ' + esc(L(C.community)) + ' → ' + esc(L(C.sku)) + ' × ' + esc(L(C.period)) + '</div>';
    var tgt = cv.target ? esc(cv.target.payload.targetRef) + ' v' + cv.target.version + '（' + esc(cv.target.payload.effectiveAt.slice(0, 10)) + ' 生效）' : '待补目标';
    if (cv.targetPending.length) tgt += '；' + cv.targetPending.map(function (e) { return 'v' + e.version + (e.payload.approvalRef ? ' 已批' : ' 未批') + '，' + esc(e.payload.effectiveAt.slice(0, 10)) + ' 生效（待生效）'; }).join('；');
    var first = card('小区投资 · 第一屏', head + kv([
      ['目标（按查看时点）', tgt, 'ou-cm-target'],
      [pendingMaterial ? '已登记投入（最终待核）' : '已投', yuan(cv.finance.cost), 'ou-cm-cost'],
      ['已核：目标小区净销', yuan(p.areas.matched || 0), 'ou-cm-matched'], ['其他小区', yuan(p.areas.other || 0)], ['待归属余额', yuan(p.areas.pending || 0), 'ou-cm-pending'], ['城市合计', yuan(p.city), 'ou-cm-city'],
      ['未核订单行', String(cv.unverified.length), 'ou-cm-unverified'],
      ['净贡献（基准 600／700）', signed(a.gain[0]) + '／' + signed(a.gain[1]), 'ou-cm-gain'], ['保本线', a.line === 'UNKNOWN' ? 'UNKNOWN' : yuan(a.line), 'ou-cm-line']
    ]) + '<div class="ou-notice ' + (a.notice.indexOf('暂缓') === 0 ? 'amber' : '') + '" id="ou-cm-notice">建议：' + esc(a.notice) + '</div>' + adviceItems(adv, 'ou-missing') +
      '<div class="ou-note">依据（已核证据）：' + (ev.length ? esc(ev.join('、')) : '无') + '；首屏、候选卡与决定表单引用同一项建议。</div>', ' id="ou-cm-first"');
    first += materialTrace(cv.finance, pendingMaterial);
    var form = card('下一档决定', '<div class="ou-note" id="ou-cm-suggest">系统建议：' + esc(a.notice) + (sug ? '（对应「' + esc(Core.ACTION_LABEL[sug]) + '」）' : '') + '</div>' +
      '<div class="ou-radio" id="ou-cm-actions">' + Object.keys(ACT).map(function (k) { return '<label><input type="radio" name="ou-act" value="' + k + '"' + (k === (sug || 'wait') ? ' checked' : '') + '> ' + ACT[k] + (k === sug ? ' · 建议' : '') + '</label>'; }).join('') + '</div>' +
      '<label>理由<textarea id="ou-cm-reason" data-suggest="' + esc(sug || '') + '" data-adopt="' + esc(Core.adoptionReason(a.notice)) + '" placeholder="另选动作时，请写本人理由">' + esc(sug ? Core.adoptionReason(a.notice) : '') + '</textarea></label>' +
      '<div class="ou-row"><label>下一复核<input id="ou-cm-review" type="date" value="2026-12-20"></label><label>申请金额（下一档）<input id="ou-cm-amount" type="number" value="' + (sug === 'wait' || sug === 'stop' ? 0 : 180) + '"></label></div>' +
      '<div class="ou-row"><label>授权引用<input id="ou-cm-auth" value="SIM-AUTH"></label><label>依据引用<input id="ou-cm-basis" value="' + esc(ev.join(',')) + '"></label></div>' +
      '<div class="ou-btns"><button class="ou-btn ghost" data-act="cm-draft" id="ou-cm-draft">保存决定（待签认）</button></div>' +
      '<div class="ou-note">采纳建议时理由自动带出建议原文；另选动作须写本人理由，不能沿用建议理由。保存时留存当时的系统建议快照。当前授权：' + esc(grant.id) + '，截至 ' + esc(grant.end) + '，限额 ' + yuan(grant.cap) + '（测试夹具：' + esc(SB.FIXTURES[fixture()].label) + '）。签认只形成模拟经营决定，不触发预算授权与支付。</div>');
    var hist = ledger.decisionHistory(C);
    var list = card('决定历史（当时建议 · 本人决定 · 理由 · 依据）', '<div id="ou-cm-decisions">' + (hist.map(function (h) {
      var st = h.state === 'approved' ? tag('已签认（模拟）', 'green') : tag('待签认', 'amber');
      var ad = h.adopted === null ? tag('无建议快照（旧版保存）', 'red') : h.adopted ? tag('采纳建议', 'green') : tag('另选', 'amber');
      var cur = hist && h.versions[h.versions.length - 1];
      return '<div class="ou-line" data-line="' + esc(h.line) + '"><b>' + esc(h.line) + '</b> 本人决定：' + esc(ACT[h.action]) + ' ' + ad + ' · 申请 ' + yuan(h.requestedAmount) + ' ' + st +
        (h.state !== 'approved' ? ' <button class="ou-mini" data-act="cm-sign" data-line="' + esc(h.line) + '" data-ver="' + cur.version + '">签认</button>' : '') +
        '<br><span class="ou-sub">当时系统建议：' + esc(h.suggestion ? h.suggestion.notice + '（净贡献 ' + h.suggestion.gain.map(signed).join('／') + '，' + h.suggestion.at.slice(5, 16).replace('T', ' ') + '）' : '无') + '</span>' +
        (h.suggestion && h.suggestion.basis ? '<br><span class="ou-sub">当时依据：目标小区净销 ' + yuan(h.suggestion.basis.matched) + '，已投 ' + yuan(h.suggestion.basis.cost) + '，保本线 ' + (h.suggestion.line === 'UNKNOWN' ? 'UNKNOWN' : yuan(h.suggestion.line)) +
          (h.suggestion.labor && h.suggestion.labor.length ? '，人工 ' + esc(h.suggestion.labor.map(function (x) { return x.state; }).join('、')) : '') + '；当时待核：' + esc((h.suggestion.items || []).map(function (x) { return x.what + '｜' + x.role + (x.material ? '（影响建议）' : ''); }).join('；') || '无') + '</span>' : '') +
        '<br><span class="ou-sub">理由：' + esc(h.reason) + '</span><br><span class="ou-sub">依据：' + esc(h.basisRefs.join('、') || '无') + ' · 版本：' + h.versions.map(function (v) { return 'v' + v.version + ' ' + v.state; }).join(' → ') + '</span></div>';
    }).join('') || '<div class="ou-empty">尚无决定</div>') + '</div>');
    return first + candidateCard(adv) + (ledger.activityOf(AC.ref) ? activityCard('read') : '') + form + list + chainCard(false) + staffCard(false) + laborCard(false) + trailCard();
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

  var MAIN = { '美顾': panelBA, '渠道负责人': panelCH, '区域销售运营': panelOPS, '财务': panelFIN, '城市经理': panelCM, '消体负责人': panelEL, '业务授权管理岗': panelAUTHZ };
  function body(tab) {
    var s = App.session;
    if (!s) return '<div class="ou-empty">请先登录</div>';
    var main = MAIN[s.role];
    if (!main) return card('无小区投资岗位', '<div class="ou-note">' + esc(s.role) + ' 不在本模块五个岗位内。</div>');
    if (tab === 'xp') return panelMine();
    if (tab === 'xl') {
      if (s.role === '美顾') return panelBA().split('<div class="ou-card"').slice(-1).map(function (x) { return '<div class="ou-card"' + x; })[0] + booksCard();
      if (s.role === '渠道负责人') return panelCH() + booksCard();
      if (s.role === '区域销售运营') { var p = view().pos; return card('POS 一本账（本档）', posSummary(p) + nodeRows(p)) + booksCard(); }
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
        if (App.session && App.tab === 'xm' && ['渠道负责人','城市经理','消体负责人'].includes(App.session.role)) {
          var routes = document.createElement('section');
          routes.className = 'wsc-coverage';
          routes.dataset.purchaseMap = App.session.role === '渠道负责人' ? 'channel' : 'read';
          c.el.prepend(routes);
          WscPurchaseMap.refresh();
        }
        if(App.session && App.tab==='xm' && ['区域销售运营','财务','城市经理'].includes(App.session.role)) {
          var form=document.createElement('div');
          c.el.prepend(form);
          WscMaterialHandoff.show(form,App.session,()=>location.reload());
        }
      }
    });
    selectPurchaseEntry();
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
      var ch = val('ou-ch-channel'), node = val('ou-ch-node'), n = seq('CH'), curCh = ledger.current('SIM-ICA', 'CH-' + ch + '-' + node, 'channel');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, version: curCh ? curCh.version + 1 : 1, previousRef: curCh ? curCh.id : null, sourceSystem: 'SIM-ICA', sourceLine: 'CH-' + ch + '-' + node, eventType: 'channel', context: ctx({ channel: ch, node: node }), actorRole: '渠道负责人', actorPerson: App.session.person, observedAt: stamp(),
        payload: (function () { var p = { nodeRef: node + '/' + ch, agreementRef: val('ou-ch-agr') || null, priceLadderRef: val('ou-ch-price') || null, resourceProofRef: val('ou-ch-proof') || null };
          if (ch !== '线下') {
            p.purchaseEntry = val('ou-ch-entry').trim() || null;
            p.addressChecked = val('ou-ch-avail') === 'available' && document.getElementById('ou-ch-delivery').checked;
          }
          if (val('ou-ch-avail')) { p.availability = val('ou-ch-avail'); p.validUntil = val('ou-ch-valid') ? val('ou-ch-valid') + ':00+08:00' : null; } return p; })() })), '已登记触点：' + ch + ' → ' + L(node));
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
    'ops-c02': function () {
      var e = SB.posEvents(Core, App.session.person)[0]; e.id = 'SIM-E1-C02'; e.sourceSystem = 'SIM-POS-C02'; e.sourceLine = 'SRC-1-C02'; e.context.community = 'NJ-C02';
      report(ledger.write(sess(), e), '已接收另一小区对同一成交的报送；城市只计一次，归属冲突列入待核');
    },
    'ops-xrefund': function () {
      var e = SB.posEvents(Core, App.session.person)[5]; e.id = 'SIM-E8'; e.sourceLine = 'SRC-8'; e.context.period = 'SIM-D3-D4'; e.context.channel = 'O2O';
      Object.assign(e.payload, { orderLine: 'NJ-R2', originalLine: 'SIM-TX-NJ-S4', amount: 50, effectiveDay: '2026-12-03', saleChannel: 'O2O', tradeLineKey: 'SIM-TX-NJ-R2' });
      report(ledger.write(sess(), e), '跨档退款 50 已记入 12-03（下一档），指回原成交 SIM-TX-NJ-S4；本档合计不变');
    },
    'ops-verp': function (el) {
      var p = el.getAttribute('data-p'), v = el.getAttribute('data-v'), cur = ledger.current('SIM-OPSV', 'VERP-' + p, 'delivery'), n = seq('VERP');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, version: cur ? cur.version + 1 : 1, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-OPSV', sourceLine: 'VERP-' + p, eventType: 'delivery', context: ctx({ community: null }), actorRole: '区域销售运营', actorPerson: App.session.person, observedAt: stamp(),
        payload: { taskRef: C.task, personRef: p, orderRef: null, verdict: v } })), (v === 'verified' ? '已核验 ' : '已退回 ') + p + ' 的交付');
    },
    'fin-share-save': function () {
      var parent = val('ou-sh-parent'), node = val('ou-sh-node'), ch = val('ou-sh-channel'), purpose = val('ou-sh-purpose'), proof = (val('ou-sh-proof') || '').trim();
      var line = 'ALLOC-' + node + '-' + ch + '-' + parent;
      report(shareWrite(line, function (cur) {
        return { node: node, channel: ch, payload: { costLine: line, category: ({ 'COST-TRADE': 'trade', 'COST-BRAND': 'brand', 'COST-SHOPPER': 'shopper' })[parent], amount: num('ou-sh-amount'), allocationRef: parent, purpose: purpose, payerRef: val('ou-sh-payer'), revisionReason: cur ? '财务重新登记份额' : null },
          evidence: proof ? [{ evidenceId: proof, sourceSystem: 'SIM-费用原件', reference: proof, objectId: node, window: C.period, asOf: stamp(), ownerRole: '财务', access: 'read', version: '1', verifier: App.session.person }] : [] };
      }), '份额已登记：' + L(node) + ' · ' + purpose);
    },
    'fin-share-withdraw': function (t) {
      var line = t.dataset.line;
      report(shareWrite(line, function (cur) { if (!cur) return null; var p = Core.clone(cur.payload); p.revisionReason = '店别证明撤回'; return { node: cur.context.node, channel: cur.context.channel, payload: p, evidence: [] }; }), '已撤回店别证明：' + line + '（金额转待核，原费用不变）');
    },
    'fin-share-unknown': function (t) {
      var line = t.dataset.line;
      report(shareWrite(line, function (cur) { if (!cur) return null; var p = Core.clone(cur.payload); p.amount = null; p.revisionReason = '份额金额改为待核'; return { node: cur.context.node, channel: cur.context.channel, payload: p, evidence: [] }; }), '份额金额已改为待核：' + line);
    },
    'fin-alloc': function () {
      var nx = { period: 'SIM-D3-D4' }, w = function (line, community, amount, alloc) {
        return ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + line, sourceSystem: 'SIM-FIN', sourceLine: line, eventType: 'cost', context: ctx(Object.assign({ community: community }, nx)), actorRole: '财务', actorPerson: App.session.person, observedAt: stamp(), payload: { costLine: line, category: 'trade', amount: amount, allocationRef: alloc } }));
      };
      var r = [w('SHARED-DISPLAY-WSC', null, 300, null), w('ALLOC-WSC-C01', 'NJ-C01', 120, 'SHARED-DISPLAY-WSC'), w('ALLOC-WSC-C02', 'NJ-C02', 90, 'SHARED-DISPLAY-WSC')];
      say(r.every(function (x) { return x.ok; }) ? 'ok' : 'warn', '共享陈列费样例：' + r.map(function (x) { return x.result; }).join('／'));
    },
    'ch-store-step': function () {
      var stp = val('ou-st-step'), n = seq('ST'), at = val('ou-st-at');
      var line = ({ order: 'PO-', arrival: 'ARR-', shelf: 'SHELF-', replenish: 'REP-' })[stp] + (val('ou-st-order') || n);
      var loc = stp === 'shelf' ? 'shelf' : stp === 'replenish' ? 'shelf' : null;
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-STORE', sourceLine: line, eventType: 'storeStep', context: ctx({ community: C.community }), actorRole: App.session.role, actorPerson: App.session.person,
        observedAt: at ? at + ':00+08:00' : stamp(), payload: { step: stp, orderRef: val('ou-st-order') || null, quantity: num('ou-st-qty'), unit: val('ou-st-unit') || null, location: loc, sourceRef: val('ou-st-src') || '（未填）' } })), '已登记' + STEP_LABEL[stp] + '：' + line);
    },
    'ch-snapshot': function () {
      var rows = []; try { rows = JSON.parse(store.get('inf_cb_mock_inventory') || '[]'); } catch (e) {}
      var sid = STORE_MAP['SIM-WSC'], hit = rows.filter(function (r) { return r.scope && r.scope.store === sid && r.sku === C.sku; }).sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); })[0];
      if (!hit) { say('warn', '本机没有 ' + sid + ' × ' + C.sku + ' 的巡店盘点快照（INF-XD 上报的是演示 SKU 名，SKU 主数据映射缺接口）'); return; }
      var loc = Core.locationFromSnapshot(hit.switches), n = seq('INV'), ref = (hit.source_ref && (hit.source_ref.submission_id || hit.source_ref.raw_ref)) || hit.ts;
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-STORE', sourceLine: 'INV-' + ref, eventType: 'storeStep', context: ctx(), actorRole: App.session.role, actorPerson: App.session.person, observedAt: hit.ts,
        payload: { step: 'inventory', orderRef: null, quantity: null, unit: null, location: loc, sourceRef: 'inventory_snapshot:' + ref } })), '已引用巡店盘点快照 ' + ref + '：' + (loc ? WHERE[loc] : 'UNKNOWN（未采集）'));
    },
    'ops-store-verify': function (el) {
      var line = el.getAttribute('data-line'), cur = ledger.current('SIM-STORE', line, 'storeStep'), n = Core.clone(cur);
      n.version = cur.version + 1; n.previousRef = cur.id; n.id = cur.id + '-v' + n.version; n.actorRole = '区域销售运营'; n.actorPerson = App.session.person; n.submittedAt = null; n.receivedAt = null;
      n.evidence = [{ evidenceId: 'SIM-EVID-STORE', sourceSystem: 'SIM-OPSV', reference: cur.payload.sourceRef, objectId: line, window: C.period, asOf: stamp(), ownerRole: '区域销售运营', access: 'read', version: String(n.version), verifier: App.session.person }];
      report(ledger.write(sess(), n), '已核实门店' + STEP_LABEL[cur.payload.step] + '：' + line);
    },
    'ops-shift': function () {
      var ref = val('ou-sh-ref'), st0 = val('ou-sh-start'), en = val('ou-sh-end');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + ref, sourceSystem: 'SIM-SHIFT', sourceLine: ref, eventType: 'staffing', context: ctx(), actorRole: '区域销售运营', actorPerson: App.session.person, observedAt: st0 + ':00+08:00',  // 观察时刻取班次进店时间：重复提交与点击时机无关
        payload: { personRef: val('ou-sh-person'), shiftRef: ref, activityRef: null, start: st0 + ':00+08:00', end: en ? en + ':00+08:00' : null, deliveryRef: null, sourceRef: (val('ou-sh-src') || 'SIM-SHIFT-SHEET') + '#' + ref } })), '已登记班次 ' + ref);
    },
    'fin-labor-included': function () { report(laborWrite({ amount: null, laborTreatment: 'included', includedIn: 'COST-SHOPPER（外包促销服务费）', revisionReason: null }, true), '已登记：外包费已含人工'); },
    'fin-labor-separate': function () { report(laborWrite({ amount: num('ou-labor-amount'), laborTreatment: 'separate', includedIn: null, revisionReason: val('ou-labor-reason') || null }, false), '已更正为另行发生，凭证待核（原记录保留）'); },
    'fin-labor-verify': function () { var cur = ledger.current('SIM-FIN', 'LABOR-WSC', 'cost'); if (!cur) { say('err', '尚未登记人工费用'); return; } report(laborWrite({ amount: cur.payload.amount, laborTreatment: cur.payload.laborTreatment, includedIn: cur.payload.includedIn, revisionReason: '劳务费凭证已核' }, true), '劳务费凭证已核'); },
    'el-accept': function () {
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-ACT-WSC-01-v1', sourceSystem: 'SIM-ICA', sourceLine: 'ACT-WSC-01', eventType: 'activity', context: ctx(), actorRole: App.session.role, actorPerson: App.session.person, observedAt: stamp(),
        payload: { activityRef: AC.ref, ownerPersonRef: App.session.person, theme: val('ou-el-theme'), brandRef: val('ou-el-brand'), sellingPoint: val('ou-el-point'), placeRef: val('ou-el-place'), scheduledAt: val('ou-el-at') + ':00+08:00', sandboxSaleApprovalRef: null } })), '已接单：' + AC.ref + '（本场唯一 A：' + App.session.person + '）');
    },
    'el-deliver': function () {
      var n = seq('DLVA');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-ICA', sourceLine: 'DLVA-' + AC.ref + '-' + App.session.person, eventType: 'delivery', context: ctx(), actorRole: App.session.role, actorPerson: App.session.person, observedAt: stamp(),
        payload: { taskRef: C.task, personRef: App.session.person, orderRef: null, verdict: 'submitted', activityRef: AC.ref } })), '本人交付已提交（本场 ' + AC.ref + '），待区域销售运营核对');
    },
    'ba-scene-exp': function () {
      var n = seq('EXPA');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-ICA', sourceLine: 'EXPA-' + n, eventType: 'experience', context: ctx(), actorRole: App.session.role, actorPerson: App.session.person, observedAt: stamp(),
        payload: { taskRef: C.task, activityRef: AC.ref, consentFollowupRef: val('ou-ba-consent') || null, visitorCount: num('ou-ba-visitors'), sampleQty: num('ou-ba-samples'), sampleUnit: val('ou-ba-unit') || null, memberRef: val('ou-ba-member') || null } })), '已记录本场居民选择（不计销售）');
    },
    'el-recall': function () {
      var stage = val('ou-rc-stage'), resp = val('ou-rc-resp'), line = 'RC-' + resp + '-' + (stage === 'onSiteUnaided' ? 'ONSITE' : 'FU'), cur = ledger.current('SIM-RECALL', line, 'recall');
      var p = { activityRef: AC.ref, respondentRef: resp, stage: stage, plannedAt: val('ou-rc-planned') ? val('ou-rc-planned') + ':00+08:00' : null, actualAt: val('ou-rc-actual') ? val('ou-rc-actual') + ':00+08:00' : null,
        promptMode: val('ou-rc-actual') ? val('ou-rc-prompt') : null, answeredBy: 'resident', brandAnswer: val('ou-rc-banswer'), statedBrand: val('ou-rc-banswer') === 'named' ? val('ou-rc-brand') || null : null,
        pointAnswer: val('ou-rc-panswer'), statedPoint: val('ou-rc-panswer') === 'named' ? val('ou-rc-point') || null : null, proofRef: val('ou-rc-proof') || null, status: 'active' };
      var r = ledger.recallResults(p, ledger.activityOf(AC.ref)); p.brandResult = r.brandResult; p.pointResult = r.pointResult;
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + line + '-v' + (cur ? cur.version + 1 : 1), version: cur ? cur.version + 1 : 1, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-RECALL', sourceLine: line, eventType: 'recall', context: ctx(), actorRole: App.session.role, actorPerson: App.session.person, observedAt: p.actualAt || p.plannedAt || stamp(), payload: p })),
        '已保存反馈 ' + resp + '：品牌 ' + RES[r.brandResult] + '，卖点 ' + RES[r.pointResult]);
    },
    'el-verify': function (el) {
      var p = el.getAttribute('data-p'), v = el.getAttribute('data-v'), line = 'VERA-' + AC.ref + '-' + p, cur = ledger.current('SIM-OPSV', line, 'delivery'), n = seq('VERA');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, version: cur ? cur.version + 1 : 1, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-OPSV', sourceLine: line, eventType: 'delivery', context: ctx({ community: null }), actorRole: App.session.role, actorPerson: App.session.person, observedAt: stamp(),
        evidence: [{ evidenceId: 'SIM-EVID-ACT', sourceSystem: 'SIM-OPSV', reference: line, objectId: line, window: C.period, asOf: stamp(), ownerRole: '区域销售运营', access: 'read', version: '1', verifier: App.session.person }],
        payload: { taskRef: C.task, personRef: p, orderRef: null, verdict: v, activityRef: AC.ref } })), (v === 'verified' ? '已核验 ' : '已退回 ') + p + ' 的本场交付');
    },
    'el-recall-verify': function (el) { recallRevise(el.getAttribute('data-line'), function (p) { if (p.pointAnswer === 'named' && !(p.stage === 'followUp' && !p.actualAt)) p.pointResult = 'recalled'; }, true, '已核验反馈'); },
    'el-recall-withdraw': function (el) { recallRevise(el.getAttribute('data-line'), function (p) { p.status = 'withdrawn'; }, false, '已撤回反馈（结果改为 UNKNOWN，原版本保留）'); },
    'el-attr-propose': function () { attrWrite(val('ou-el-attr-key'), 'pending', val('ou-el-attr-proof')); },
    'el-attr': function (el) { attrWrite(el.getAttribute('data-key'), el.getAttribute('data-v'), null); },
    'el-open-sale': function () {
      var cur = ledger.activityOf(AC.ref), n = Core.clone(cur);
      n.version = cur.version + 1; n.previousRef = cur.id; n.id = 'SIM-ACT-WSC-01-v' + n.version; n.submittedAt = null; n.receivedAt = null; n.payload.sandboxSaleApprovalRef = val('ou-el-appr') || null;
      report(ledger.write(sess(), n), '本场已引用模拟授权开启现场售卖：' + n.payload.sandboxSaleApprovalRef);
    },
    'el-sale': function () {
      var n = seq('SALE');
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, sourceSystem: 'SIM-ICA', sourceLine: n, eventType: 'onsiteSale', context: ctx(), actorRole: App.session.role, actorPerson: App.session.person, observedAt: val('ou-el-sold') + ':00+08:00',
        payload: { activityRef: AC.ref, approvalRef: val('ou-el-appr') || null, tradeLineKey: 'SIM-TX-ONSITE-' + n, amount: num('ou-el-amt'), placeRef: val('ou-el-splace'), soldAt: val('ou-el-sold') + ':00+08:00' } })), '模拟交易已记录（待 POS 原行，不计净销）');
    },
    'az-save': function () {
      var ref = val('ou-az-ref'), cur = ledger.approvalOf(ref), dt = function (id) { return val(id) + ':00+08:00'; };
      report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + ref + '-v' + (cur ? cur.version + 1 : 1), version: cur ? cur.version + 1 : 1, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-AUTHZ', sourceLine: ref, eventType: 'saleApproval', context: ctx({ community: null }), actorRole: App.session.role, actorPerson: App.session.person, observedAt: stamp(),
        payload: { approvalRef: ref, activityRef: val('ou-az-act'), placeRef: val('ou-az-place'), sku: val('ou-az-sku'), grantedRoles: val('ou-az-roles').split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean), source: val('ou-az-src'), issuedAt: dt('ou-az-issued'), validFrom: dt('ou-az-from'), validTo: dt('ou-az-to'), revoked: false } })), '已登记模拟授权 ' + ref);
    },
    'az-revoke': function (el) {
      var cur = ledger.approvalOf(el.getAttribute('data-ref')), n = Core.clone(cur);
      n.version = cur.version + 1; n.previousRef = cur.id; n.id = cur.id + '-R'; n.submittedAt = null; n.receivedAt = null; n.actorPerson = App.session.person; n.payload.revoked = true;
      report(ledger.write(sess(), n), '已撤销模拟授权 ' + cur.payload.approvalRef + '（原记录保留）');
    },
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
      var r = ledger.draftDecision(sess(), { line: n, ctx: Object.assign({}, C, { at: Core.nowIso() }), action: act, reason: val('ou-cm-reason'), basisRefs: basis,
        nextReview: val('ou-cm-review') ? val('ou-cm-review') + 'T10:00:00+08:00' : null, authorityRef: val('ou-cm-auth') || null, requestedAmount: num('ou-cm-amount') });
      if (r.ok) say('ok', '决定已保存，待签认：' + ACT[act] + (r.adopted ? '（采纳系统建议）' : '（另选，已记录本人理由与当时建议）'));
      else say('err', '未保存：' + r.reason);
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
  function recallRevise(line, mut, verified, okText) {
    var cur = ledger.current('SIM-RECALL', line, 'recall'), n = Core.clone(cur);
    n.version = cur.version + 1; n.previousRef = cur.id; n.id = cur.id + '-' + seq('RV'); n.actorRole = App.session.role; n.actorPerson = App.session.person; n.submittedAt = null; n.receivedAt = null;
    mut(n.payload);
    n.evidence = verified ? [{ evidenceId: 'SIM-EVID-RECALL', sourceSystem: 'SIM-OPSV', reference: line, objectId: line, window: C.period, asOf: stamp(), ownerRole: '区域销售运营', access: 'read', version: String(n.version), verifier: App.session.person }] : cur.evidence;
    report(ledger.write(sess(), n), okText + ' ' + line);
  }
  function attrWrite(key, state, proof) {
    var line = 'ATTR-' + AC.ref + '-' + key, cur = ledger.current('SIM-ICA', line, 'attribution'), n = seq('ATTR');
    report(ledger.write(sess(), Core.makeEvent({ id: 'SIM-' + n, version: cur ? cur.version + 1 : 1, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-ICA', sourceLine: line, eventType: 'attribution', context: ctx(), actorRole: App.session.role, actorPerson: App.session.person, observedAt: stamp(),
      evidence: state === 'verified' ? [{ evidenceId: 'SIM-EVID-ATTR', sourceSystem: 'SIM-OPSV', reference: key, objectId: key, window: C.period, asOf: stamp(), ownerRole: '区域销售运营', access: 'read', version: '1', verifier: App.session.person }] : [],
      payload: { activityRef: AC.ref, tradeLineKey: key, proofRef: proof || (cur ? cur.payload.proofRef : '（未填）'), state: state } })), state === 'pending' ? '已提议关联，待区域销售运营核定' : state === 'verified' ? '已核定本场归属 ' + key : '已撤证：本场行转待核（' + key + '）');
  }
  function laborWrite(extra, verified) {
    var cur = ledger.current('SIM-FIN', 'LABOR-WSC', 'cost'), ver = cur ? cur.version + 1 : 1, n = seq('LAB');
    return ledger.write(sess(), Core.makeEvent({ id: 'SIM-LABOR-WSC-v' + ver + '-' + n, version: ver, previousRef: cur ? cur.id : null, sourceSystem: 'SIM-FIN', sourceLine: 'LABOR-WSC', eventType: 'cost', context: ctx(), actorRole: '财务', actorPerson: App.session.person, observedAt: stamp(),
      evidence: verified ? [{ evidenceId: 'SIM-EVID-COST', sourceSystem: 'SIM-FIN', reference: 'LABOR-WSC', objectId: 'LABOR-WSC', window: C.period, asOf: stamp(), ownerRole: '财务', access: 'read', version: String(ver), verifier: App.session.person }] : [],
      payload: Object.assign({ costLine: 'LABOR-WSC', category: 'shopper', allocationRef: null }, extra) }));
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
      ev.preventDefault();
      if (t.dataset.act === 'ch-save') {
        if (t.disabled) return;
        t.disabled = true;
        const saveRoute = function () {
          const raw = store.get(KEY);
          if (raw) {
            const latest = JSON.parse(raw);
            if (!Array.isArray(latest.events)) throw new Error('账本记录无法读取');
            Object.assign(ledger.state, latest);
          }
          f(t);
        };
        const saving = navigator.locks ? navigator.locks.request(KEY, saveRoute) : Promise.resolve().then(saveRoute);
        saving.catch(function () { say('err', '渠道记录保存失败，请核对本机账本后重试。'); })
          .finally(function () { App.render(); });
        return;
      }
      f(t); App.render();
    });
    el.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t && (t.id === 'ou-ch-channel' || t.id === 'ou-ch-node')) selectPurchaseEntry();
      if (!t || t.name !== 'ou-act') return;
      var r = root.document.getElementById('ou-cm-reason'), amt = root.document.getElementById('ou-cm-amount');
      if (!r) return;
      var sug = r.getAttribute('data-suggest'), adopt = r.getAttribute('data-adopt');
      if (t.value === sug) r.value = adopt;
      else if (r.value === adopt || !r.value) { r.value = ''; r.placeholder = '另选「' + ACT[t.value] + '」：请写本人理由（系统建议是' + (sug ? '「' + ACT[sug] + '」' : '无') + '）'; }
      if (amt) amt.value = (t.value === 'wait' || t.value === 'stop') ? 0 : 180;
    });
    App.render();
  };

  root.OUApp = App;
})(typeof window !== 'undefined' ? window : this);
