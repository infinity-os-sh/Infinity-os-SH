/* 吴所村候选购买路径。只读现有渠道账，岗位在原表单更新。 */
(function () {
  'use strict';
  const key = 'ou_ica_community_v1_1';
  const nodes = { 'SIM-WSC': '吴所村社区店', 'SIM-O2O-HUB': '前置仓', 'SIM-TEST-STORE-B': '测试乙店（仅测试，无真实门店）' };
  const proposed = [
    { channel: '线下', node: 'SIM-WSC' },
    { channel: 'O2O', node: 'SIM-O2O-HUB' }
  ];
  function name(row) {
    const node = nodes[row.node] || row.node;
    if (row.channel === '线下') return '到店 · ' + node;
    return (row.channel === 'O2O' ? '线上到家' : '线上下单') + '（' + node + '履约）';
  }
  function element(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  function draw(host) {
    const expanded = new Set(Array.from(host.querySelectorAll('details[open]'), d => d.dataset.route));
    const doc = document.createDocumentFragment();
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved !== null && !Array.isArray(saved.events)) throw Error();
      const ledger = OUCore.createLedger({ load: () => saved });
      const rows = ledger.purchaseRoutes(OUSandbox.CTX);
      for (const route of proposed) {
        if (!rows.some(r => r.channel === route.channel && r.node === route.node)) {
          rows.push({ ...route, effective: 'unknown', status: '待核（尚未登记）' });
        }
      }
      // v0.2 本档投入：活动、周边店、区域同一组数（只读）
      const inv = window.WscInvestment && ledger.investmentView ? ledger.investmentView(OUSandbox.CTX) : null;
      if (inv) {
        const known = {}; rows.forEach(r => { known[r.channel + '|' + r.node] = true; });
        WscInvestment.extraNodes(inv, known).forEach(x => rows.push({ ...x, effective: 'unknown', status: '投入记录（不在购买指引）', investmentOnly: true }));
      }
      const signature = JSON.stringify(rows) + '|' + (inv ? JSON.stringify([inv.total, inv.assigned, inv.items]) : '');
      if (host.dataset.signature === signature) return;
      const good = rows.filter(r => r.residentReady);
      doc.append(element('strong', '吴所村居民购买指引'), element('p',
        good.length ? '本场可推荐　' + good.map(r => r.purchaseEntry && r.channel !== '线下' ? r.purchaseEntry : name(r)).join('、') : '购买入口待核，暂缓向居民推荐。'));
      const diagram = element('div', '');
      diagram.className = 'wsc-paths';
      const origin = element('div', '吴所村 · 体验点');
      origin.className = 'wsc-origin';
      diagram.append(origin);
      const branches = element('div', '');
      branches.className = 'wsc-branches';
      diagram.append(branches);
      doc.append(diagram);
      rows.forEach(row => {
        const item = document.createElement('details');
        item.dataset.route = JSON.stringify([row.channel,row.node]);
        item.open = expanded.has(item.dataset.route);
        const pin = element('button', name(row) + '　' + row.status.split(/[（｜]/)[0]);
        pin.type = 'button';
        pin.dataset.state = row.effective === 'available' && !row.residentReady ? 'unknown' : row.effective;
        pin.addEventListener('click', () => { item.open = true; item.querySelector('summary').focus(); });
        branches.append(pin);
        item.append(element('summary', name(row) + '　' + row.status));
        item.append(element('p', '履约节点　' + (nodes[row.node] || row.node)));
        item.append(element('p', '服务小区　吴所村（沙箱） · SKU ' + OUSandbox.CTX.sku));
        if (row.validUntil && Number.isFinite(Date.parse(row.validUntil))) {
          item.append(element('p', '有效至　' + new Date(row.validUntil).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai',hour12:false}) + '（南京）'));
        }
        if (row.channel !== '线下' && row.purchaseEntry && (row.residentReady || host.dataset.purchaseMap === 'channel')) {
          item.append(element('p','居民下单路径　' + row.purchaseEntry));
        }
        if (row.owner && row.observedAt && Number.isFinite(Date.parse(row.observedAt))) {
          item.append(element('p', '登记人　' + row.owner + ' · ' + new Date(row.observedAt).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai',hour12:false}) + '（南京）'));
        }
        if (row.proof) item.append(element('p', '渠道登记凭证　' + row.proof));
        if (inv) item.append(WscInvestment.target(inv, 'node', row.node, row.channel));
        if (!row.residentReady && !row.investmentOnly) {
          const action = row.effective === 'unavailable' ?
            (row.channel === '线下' ? '核查到货、上架，再更新可购状态。' : '按小区地址复查可下单及配送范围，再更新指引。') :
            (row.effective === 'available' ? '补齐下单路径，并用小区地址复核配送。' : '核对购买条件、凭证和有效期。');
          item.append(element('p','渠道负责人待办　' + action));
        }
        doc.append(item);
      });
      if (inv) doc.append(WscInvestment.area(inv, ledger));
      if (host.dataset.purchaseMap === 'channel') {
        const issues = rows.filter(r=>!r.residentReady);
        doc.prepend(element('p', '我的待核或整改触点　' + (issues.map(name).join('、') || '无')));
        const link=element('a','去原表登记或更新'); link.href='#ou-ch-channel'; doc.append(link);
      } else if (host.dataset.purchaseMap === 'road') {
        const link=element('a','打开渠道岗位入口'); link.href='ou-community-invest.html'; doc.append(link);
      }
      host.dataset.signature = signature;
    } catch (_) { delete host.dataset.signature; doc.append(element('p','无法读取本机渠道账，购买入口待核。')); }
    host.replaceChildren(doc);
  }
  function refresh() {
    document.querySelectorAll('[data-purchase-map]').forEach(draw);
  }
  window.WscPurchaseMap = { refresh };
  window.addEventListener('storage', e => { if (e.key === key || e.key === null) refresh(); });
  window.addEventListener('pageshow',refresh);
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) refresh(); });
  document.addEventListener('toggle',e=>{ if(e.target.id==='wsc-coverage' && e.target.open) refresh(); },true);
  setInterval(()=>{ if(!document.hidden) refresh(); },30000);
})();
