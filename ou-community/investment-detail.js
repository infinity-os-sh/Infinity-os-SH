/* 吴所村 v0.2 · 本档投入明细（活动／周边店／区域）。
   只读 OUCore 账本的 investmentView，同一组数供三处使用；不写账、不推算。金额 ASSUMPTION。 */
(function (root) {
  'use strict';
  var SRC = { brand: 'Brand', trade: 'Trade', shopper: 'Shopper' };
  var PURPOSE_NOTE = { 进货: '进货与可得', 陈列: '陈列与可见', 动销: '动销与乐购' };
  function el(tag, text, cls) { var e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = text; if (cls) e.className = cls; return e; }
  function yuan(n) { return n === null || n === undefined ? 'UNKNOWN' : '¥' + Number(n).toLocaleString('zh-CN'); }
  function itemLine(x) {
    var row = el('div', null, 'wsc-inv-item' + (x.counted ? '' : ' pending'));
    row.dataset.line = x.line;
    row.append(el('b', yuan(x.amount)), el('span', ' · ' + (SRC[x.category] || '来源待核') + ' · ' + x.state));
    var refs = el('small', '凭证 ' + (x.basis.length ? x.basis.join('、') : '待补') + ' · 原费用行 ' + x.parentLine + (x.treatment ? ' · ' + x.treatment : '') + (x.version > 1 ? ' · v' + x.version : ''));
    row.append(el('br'), refs);
    if (x.previousBasis && x.previousBasis.length && !x.counted) row.append(el('br'), el('small', '旧证据 ' + x.previousBasis.join('、') + (x.revisionReason ? ' · 更正原因 ' + x.revisionReason : '')));
    return row;
  }
  // 单个对象（门店节点或活动）：按进货、陈列、动销分组；没有明细显示「待核」
  function target(view, type, ref, channel) {
    var t = view.forTarget(type, ref, channel), box = el('div', null, 'wsc-inv');
    box.dataset.invTarget = type + ':' + ref + (channel ? ':' + channel : '');
    box.append(el('strong', '本档投入 · ' + (t.counted ? '已归属 ' + yuan(t.counted) : '暂无已核投入')));
    ['进货', '陈列', '动销'].forEach(function (p) {
      var g = el('div', null, 'wsc-inv-group'); g.dataset.purpose = p;
      g.append(el('span', p + '（' + PURPOSE_NOTE[p] + '）', 'wsc-inv-h'));
      if (t.groups[p].length) t.groups[p].forEach(function (x) { g.append(itemLine(x)); });
      else g.append(el('div', '待核（无明细）', 'wsc-inv-empty'));
      box.append(g);
    });
    if (t.groups['用途待核'].length) { var u = el('div', null, 'wsc-inv-group'); u.append(el('span', '用途待核', 'wsc-inv-h')); t.groups['用途待核'].forEach(function (x) { u.append(itemLine(x)); }); box.append(u); }
    var pend = el('details', null, 'wsc-inv-pending');
    pend.append(el('summary', '待补凭证 ' + t.pending.length + ' 条'));
    if (t.pending.length) t.pending.forEach(function (x) { pend.append(el('div', x.line + ' · ' + yuan(x.amount) + ' · ' + x.state)); });
    else pend.append(el('div', '无'));
    box.append(pend);
    return box;
  }
  // 区域：按 Brand／Trade／Shopper 回到同一总额；已归属与待归属；各原费用的两个状态分开显示
  function area(view, ledger) {
    var box = el('div', null, 'wsc-inv wsc-inv-area');
    box.append(el('strong', '本档投入 · 吴所村区域（' + view.ctx.period + ' · ' + view.ctx.sku + '）'));
    var parts = Object.keys(SRC).map(function (k) { return SRC[k] + ' ' + yuan(view.bySource[k] || 0); });
    box.append(el('div', parts.join(' ＋ ') + ' ＝ ' + (view.total === null ? '已知小计 ' + yuan(view.knownSubtotal) + ' ＋ 金额待核（' + view.sourceUnknown.join('、') + '）' : yuan(view.total)), 'wsc-inv-sum'));
    var a = el('div', null, 'wsc-inv-sum'); a.dataset.area = 'assigned';
    a.append(el('span', '已归属 '), el('b', yuan(view.assigned)), el('span', ' · 待归属 '), el('b', yuan(view.pending)));
    box.append(a);
    var lines = {}; view.items.filter(function (x) { return x.kind === 'share'; }).forEach(function (x) { lines[x.parentLine] = true; });
    Object.keys(lines).forEach(function (line) {
      var v = ledger.allocationView(line);
      box.append(el('div', line + '：已提交份额证据齐 ' + (v.evidenceComplete ? '是' : '否') + ' · 原费用已分完 ' + (v.fullyAllocated ? '是' : '否（余 ' + yuan(v.unallocated) + ' 待归属）') + (v.state.indexOf('超分摊') === 0 ? ' · 超分摊异常，待核' : ''), 'wsc-inv-flag'));
    });
    (view.legacyShares || []).forEach(function (x) { box.append(el('div', x.line + ' ' + yuan(x.amount) + ' · ' + x.note, 'wsc-inv-flag')); });
    box.append(el('small', '预算－实投：UNKNOWN（缺同口径批准预算）；首购、净动销与增量贡献：UNKNOWN', 'wsc-inv-note'));
    return box;
  }
  // 有份额指向、但不在原购买路径里的门店（例如测试乙店）：只按数据列出，不新增推荐
  function extraNodes(view, known) {
    var seen = {};
    view.items.forEach(function (x) { if (x.kind === 'share' && x.targetRef) { var k = (x.channel || '线下') + '|' + x.targetRef; if (!known[k]) seen[k] = { channel: x.channel || '线下', node: x.targetRef }; } });
    return Object.keys(seen).map(function (k) { return seen[k]; });
  }
  root.WscInvestment = { target: target, area: area, extraNodes: extraNodes, yuan: yuan };
})(typeof window !== 'undefined' ? window : globalThis);
