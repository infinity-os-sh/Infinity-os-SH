"""
ICA 小区投资 v1.1 · 五岗端到端（从正常页面入口操作）
运行：python3 -I ou-community/tests/e2e_five_roles.py <base_url> <输出目录>
设备：Playwright Chromium + iPhone 13 / iPad Pro 11（竖、横）设备仿真 —— 属模拟器测试，不是 Safari 引擎，不是真机。
数据：全部 ASSUMPTION（沙箱底账存浏览器本机 localStorage）。
"""
import json, os, sys, time, pathlib
from playwright.sync_api import sync_playwright, expect

BASE, OUT = sys.argv[1].rstrip('/'), pathlib.Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
log, shots = [], []
ICA_PAGE = os.environ.get('OU_ICA_PAGE', 'ica-v35-0601-wired.html')
MOD_PAGE = os.environ.get('OU_MOD_PAGE', 'ou-community-invest.html')


def rec(step, expected, actual):
    ok = expected == actual
    log.append({'step': step, 'expected': expected, 'actual': actual, 'pass': ok})
    if not ok:
        raise AssertionError(f'{step}: expected {expected!r}, got {actual!r}')


def shot(page, name, full=True):
    p = OUT / f'{len(shots)+1:02d}_{name}.png'
    page.screenshot(path=str(p), full_page=full)
    shots.append(p.name)


def text(page, sel):
    return page.locator(sel).first.inner_text().strip()


def msg(page):
    return text(page, '#ou-msg')


def ica_login(page, login_id):
    page.goto(f'{BASE}/{ICA_PAGE}', wait_until='domcontentloaded')
    page.locator('#icaCbId').fill(login_id)
    page.locator('#icaCbGo').click()
    expect(page.locator('#ouIcaTask')).to_be_visible()


def mod_login(page, login_id, tab=None):
    page.goto(f'{BASE}/{MOD_PAGE}' + (f'?tab={tab}' if tab else ''), wait_until='domcontentloaded')
    page.wait_for_function("document.getElementById('who').textContent!=='' ")
    if not page.locator('#login').is_visible() and login_id not in text(page, '#who'):
        logout(page)  # 同源会话是别的岗位：先切换
    if page.locator('#login').is_visible():
        page.locator('#loginId').fill(login_id)
        page.locator('#loginGo').click()
    expect(page.locator('#login')).to_be_hidden()


def ch_save(page):
    """e5dc1063 起渠道保存走 Web Locks（异步）：点保存后等按钮恢复、提示出现。"""
    before = page.locator('#ou-msg').inner_text() if page.locator('#ou-msg').count() else ''
    page.locator('#ou-ch-save').click()
    page.wait_for_function("(b)=>{const m=document.getElementById('ou-msg');const s=document.getElementById('ou-ch-save');return m&&m.textContent!==b&&s&&!s.disabled}", arg=before)


def logout(page):
    page.locator('#tab-xp').click()
    page.locator('#ou-logout').click()
    expect(page.locator('#login')).to_be_visible()


def relogin(page, login_id):
    logout(page)
    page.locator('#loginId').fill(login_id)
    page.locator('#loginGo').click()
    expect(page.locator('#login')).to_be_hidden()
    page.locator('#tab-xm').click()


with sync_playwright() as p:
    browser = p.chromium.launch()
    phone = browser.new_context(**p.devices['iPhone 13'])
    phone.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    page = phone.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    # ── ① 美顾：原 ICA → 路上 → 原 L6 任务 → 登记社区体验 ──
    ica_login(page, 'SIM-BA-01')
    page.evaluate("localStorage.removeItem('ou_ica_community_v1_1');localStorage.removeItem('ou_ica_community_fixture')")
    ica_login(page, 'SIM-BA-01')
    rec('BA 原任务卡在原 ICA 路上屏', True, 'SIM-L6-WSC' in text(page, '#ou-task-card'))
    rec('BA 首页无 ROI／放款控件', 0, page.locator('#ouIcaTask [data-act^="cm-"], #ouIcaTask [data-act^="fin-"], #ouIcaTask #ou-gain1, #ouIcaTask #ou-trail').count())
    shot(page, 'iphone_ICA_meigu_original_task')
    page.locator('#ou-exp-taste').fill('40'); page.locator('#ou-exp-consent').fill('6')
    page.locator('#ou-exp-save').click()
    rec('BA 体验保存', True, msg(page).startswith('体验已保存，已挂到原任务 SIM-L6-WSC'))
    rec('BA 只有体验时销售行为零', '0', text(page, '#ou-ba-salelines'))
    shot(page, 'iphone_ICA_meigu_experience_saved')
    # 重新打开原 ICA，重新登录后仍能追到原任务
    ica_login(page, 'SIM-BA-01')
    lst = text(page, '#ou-exp-list')
    rec('BA 重新打开后体验仍在且指向原任务', True, '原任务 SIM-L6-WSC' in lst and '试吃 40 份' in lst and '自愿跟进 6 人' in lst)
    page.locator('#ou-exp-deliver').click()
    rec('BA 交付上报主管', True, '交付已上报主管' in msg(page))
    shot(page, 'iphone_ICA_meigu_reopened_delivered')
    # 第二位执行人（多人交付）：同一原任务
    ica_login(page, 'SIM-BA-02')
    rec('BA-02 原任务卡列出两位执行人', True, 'SIM-BA-01、SIM-BA-02' in text(page, '#ou-task-card'))
    page.locator('#ou-exp-taste').fill('15'); page.locator('#ou-exp-consent').fill('2'); page.locator('#ou-exp-save').click()
    page.locator('#ou-exp-deliver').click()
    rec('BA-02 分别提交交付', True, '交付已上报主管' in msg(page))
    # 非美顾工号登录原 ICA：不能登记
    ica_login(page, 'SIM-M')
    rec('原 ICA 非美顾工号看不到体验表单', 0, page.locator('#ou-exp-save').count())

    # ── ② 渠道负责人：落实购买触点 ──
    mod_login(page, 'SIM-CH-01')
    page.locator('#ou-ch-channel').select_option('线下'); page.locator('#ou-ch-node').select_option('SIM-WSC'); ch_save(page)
    page.locator('#ou-ch-channel').select_option('O2O'); page.locator('#ou-ch-node').select_option('SIM-WSC'); page.locator('#ou-ch-proof').fill('SIM-RES-O2O-01'); ch_save(page)
    chl = text(page, '#ou-ch-list')
    rec('CH 线下与 O2O 触点分别记录成交渠道与履约节点', True, '线下 → 履约 吴所村社区店' in chl and 'O2O → 履约 吴所村社区店' in chl)
    rec('CH 页面没有代录购买入口', 0, page.locator('#ou-ops-import').count())
    shot(page, 'iphone_channel_touchpoints')

    # ── ③ 区域销售运营：POS、重送、冲突、核对 ──
    relogin(page, 'SIM-OPS-01')
    page.locator('#ou-ops-import').click()
    rec('OPS 导入七行', '导入 7 行：新入账 7，重复 0，同键异值 0，拒绝 0', msg(page))
    vals = lambda: {k: text(page, '#ou-' + k) for k in ['day1', 'day2', 'area-matched', 'area-other', 'area-pending', 'city']}
    want = {'day1': '¥900', 'day2': '¥900', 'area-matched': '¥1,200', 'area-other': '¥200', 'area-pending': '¥400', 'city': '¥1,800'}
    rec('OPS 两日各900、目标1200、其他200、待归属400、城市1800', want, vals())
    rec('OPS 线上成交700＋门店履约700只计一次', True, '与成交同一交易键，只计一次' in text(page, '#ou-pos-table >> xpath=..'))
    shot(page, 'iphone_ops_imported')
    page.locator('#ou-ops-resend').click()
    rec('OPS 整批重送判重复', '整批重送 · 导入 7 行：新入账 0，重复 7，同键异值 0，拒绝 0', msg(page))
    rec('OPS 重送后金额不增', want, vals())
    page.locator('#ou-ops-alt710').click()
    page.locator('#ou-ops-same610').click()
    cf = text(page, '#ou-conflicts')
    rec('OPS 同键异额进入待核（700／710、600／610），合计不变', (True, True, '¥1,800'), ('已接收 ¥700，新报 ¥710' in cf, '已接收 ¥600，新报 ¥610' in cf, text(page, '#ou-city')))
    shot(page, 'iphone_ops_resend_conflicts')
    while page.locator('[data-act="ops-verify"]').count():
        page.locator('[data-act="ops-verify"]').first.click()
    rec('OPS 五笔成交全部核对', 5, page.locator('#ou-pos-table >> text=已核').count())
    # 多人交付：分别核验，一人通过一人退回；销售不变
    page.locator('#ou-deliveries [data-person="SIM-BA-01"] [data-v="verified"]').click()
    page.locator('#ou-deliveries [data-person="SIM-BA-02"] [data-v="returned"]').click()
    dl = text(page, '#ou-deliveries')
    rec('OPS 多人交付分别核验（BA-01 已核、BA-02 退回），城市仍1800', (True, True, '¥1,800'), ('SIM-BA-01 交付已核' in dl, 'SIM-BA-02 交付退回' in dl, text(page, '#ou-city')))
    # 同店两小区：同一成交被另一小区再报，城市只计一次
    page.locator('#ou-ops-c02').click()
    rec('OPS 同一成交被另一小区报送：城市仍1800，归属冲突待核', (True, '¥1,800'), ('已接收 NJ-C01，新报 NJ-C02' in text(page, '#ou-conflicts'), text(page, '#ou-city')))
    rec('OPS 门店服务多个归属，门店合计＝城市合计', True, '门店合计 ¥1,800' in text(page, '#ou-node-SIM-WSC'))
    # 跨档退款：记在 12-03 下一档，指回原成交；本档不变
    page.locator('#ou-ops-xrefund').click()
    rec('OPS 跨档退款：本档仍1800，下一档记 −50 并指回 S4', (True, '¥1,800'), ('SIM-D3-D4 · 2026-12-03 · NJ-R2 −¥50 → 指回原成交 SIM-TX-NJ-S4（SIM-D1-D2 2026-12-02，归属 目标小区）' in text(page, '#ou-other-periods'), text(page, '#ou-city')))
    shot(page, 'iphone_ops_multi_delivery_xperiod_refund')

    # ── ④ 财务：投入、漏损、基准；逐项撤证 ──
    relogin(page, 'SIM-FIN-01')
    page.locator('#ou-fin-save').click()
    fin = lambda: (text(page, '#ou-gain1'), text(page, '#ou-gain2'), text(page, '#ou-line'), text(page, '#ou-fin-notice'))
    rec('FIN 基准600／700 → +20／−20，保本650，暂缓追加', ('+20', '−20', '¥650', '暂缓追加｜跨线或保本'), fin())
    shot(page, 'iphone_finance_contribution')
    for btn, what, role in [('#ou-drop-cost', '本档投入核销原件', '财务核验岗'), ('#ou-drop-loss', '渠道迁移及漏损核对原件', '财务核验岗'), ('#ou-drop-base', '可比无活动窗口 POS 原件（原件缺失）', '区域销售运营')]:
        page.locator(btn).click()
        m = text(page, '#ou-missing')
        rec(f'FIN 撤证 {btn} → 指出缺件与岗位', True, f'缺件：{what} → 补证岗位：{role}' in m and text(page, '#ou-fin-notice').startswith('暂缓追加'))
        shot(page, 'iphone_finance_' + btn[8:])
        page.locator('#ou-fin-restore').click()
        rec(f'FIN 补回后恢复 {btn}', ('+20', '−20', '¥650', '暂缓追加｜跨线或保本'), fin())
    page.locator('#ou-fin-alloc').click()
    rec('FIN 共享陈列费（v0.2 口径）：旧分摊行列历史申报／待核，待归属 300；旧口径仍可查 210／90', ('¥300', '¥300', '¥300', '平衡（含待核份额）', '否／否', '分摊 ¥210，余额 ¥90'), tuple(text(page, '#ou-alloc-' + k) for k in ['total', 'rest', 'sum', 'state', 'flags', 'legacy']))
    rec('FIN 下一档分摊不影响本档净贡献', ('+20', '−20', '¥650', '暂缓追加｜跨线或保本'), fin())
    shot(page, 'iphone_finance_shared_allocation')
    page.locator('#ou-fake-receipt').click()
    rec('FIN 业务端冒写预算回执被拒', '拒绝：非预算来源', msg(page))

    # ── ⑤ 城市经理：第一屏 → 决定 → 签认；越权／过期／超限／缺依据 ──
    relogin(page, 'SIM-M')
    rec('CM 第一屏：已投、已核、净贡献、保本、建议', ('¥180', '¥1,200', '¥400', '¥1,800', '0', '+20／−20', '¥650'),
        tuple(text(page, '#ou-cm-' + k) for k in ['cost', 'matched', 'pending', 'city', 'unverified', 'gain', 'line']))
    rec('CM 建议为暂缓追加', '建议：暂缓追加｜跨线或保本', text(page, '#ou-cm-notice'))
    shot(page, 'iphone_city_manager_first_screen')

    rec('CM 目标按查看时点：v1 生效，v2 已批待生效', True, 'SIM-TGT-WSC v1（2026-12-01 生效）' in text(page, '#ou-cm-target') and 'v2 已批，2026-12-10 生效（待生效）' in text(page, '#ou-cm-target'))
    adopt = '采纳系统建议：暂缓追加｜跨线或保本'
    rec('CM 默认选中系统建议的动作，理由带出建议原文', ('wait', adopt), (page.locator('input[name="ou-act"]:checked').get_attribute('value'), page.locator('#ou-cm-reason').input_value()))

    def lines():
        return page.evaluate("() => OUApp.ledger.decisionHistory(OUSandbox.CTX).map(h => h.line)")

    def fix(name):
        page.locator('#tab-xp').click(); page.locator('#ou-fix-' + name).click(); page.locator('#tab-xm').click()

    def sign(line):
        page.locator(f'#ou-cm-decisions [data-act="cm-sign"][data-line="{line}"]').click()
        return msg(page)

    # 例一：采纳建议
    page.locator('#ou-cm-draft').click()
    rec('CM 例一 采纳建议：保存', '决定已保存，待签认：先补证（采纳系统建议）', msg(page))
    line_a = lines()[0]
    # 例二：另选「同规模再试」——先复现 DEC-60 的情形，再写本人理由
    page.locator('input[name="ou-act"][value="repeat"]').check()
    rec('CM 另选动作后理由清空待写', '', page.locator('#ou-cm-reason').input_value())
    page.locator('#ou-cm-draft').click()
    rec('CM 另选动作不写理由：拦下', '未保存：另选「同规模再试」须写本人理由', msg(page))
    page.locator('input[name="ou-act"][value="repeat"]').check(); page.locator('#ou-cm-reason').fill(adopt); page.locator('#ou-cm-draft').click()
    rec('CM 另选动作沿用建议理由（DEC-60 情形）：拦下', '未保存：另选「同规模再试」不能沿用系统建议的理由，请写本人理由', msg(page))
    own = '吴所村 O2O 复购已起，同规模再试一档，同时补可比基准原件'
    page.locator('input[name="ou-act"][value="repeat"]').check(); page.locator('#ou-cm-reason').fill(own); page.locator('#ou-cm-amount').fill('180'); page.locator('#ou-cm-draft').click()
    rec('CM 例二 另选动作写本人理由：保存', '决定已保存，待签认：同规模再试（另选，已记录本人理由与当时建议）', msg(page))
    line_b = lines()[0]
    # 拒绝：过期、超限（对例二 180）、缺依据
    fix('expired'); rec('CM 授权过期不能形成有效批准', '不能形成有效批准：授权无效或过期', sign(line_b))
    fix('cap100'); rec('CM 超限不能形成有效批准', '不能形成有效批准：超过授权限额', sign(line_b))
    fix('normal')
    page.locator('#ou-cm-basis').fill(''); page.locator('#ou-cm-draft').click()
    line_c = lines()[0]
    rec('CM 缺签认依据不能形成有效批准', '不能形成有效批准：缺签认依据', sign(line_c))
    shot(page, 'iphone_city_manager_rejections')
    # 两例签认，均不放款
    rec('CM 例一签认', '模拟经营签认已记录；未触发预算授权与支付', sign(line_a))
    rec('CM 例二签认', '模拟经营签认已记录；未触发预算授权与支付', sign(line_b))
    hb = text(page, f'#ou-cm-decisions [data-line="{line_b}"]'); ha = text(page, f'#ou-cm-decisions [data-line="{line_a}"]')
    rec('CM 例一历史：采纳建议，动作与理由一致', True, '本人决定：先补证 采纳建议' in ha and '当时系统建议：暂缓追加｜跨线或保本' in ha and '理由：' + adopt in ha)
    rec('CM 例二历史：当时建议、本人决定、本人理由、依据、版本', True, all(x in hb for x in ['本人决定：同规模再试 另选', '当时系统建议：暂缓追加｜跨线或保本（净贡献 +20／−20', '理由：' + own, '依据：SIM-EVID-POS、SIM-EVID-COST、SIM-EVID-BASE', 'v1 submitted → v2 approved']))
    rec('CM 决定／授权／支付分别记录且未放款', (True, True, '无：未发生实际支付', '¥0'),
        ('同规模再试（模拟签认）' in text(page, '#ou-trail-decision') and '先补证（模拟签认）' in text(page, '#ou-trail-decision'), text(page, '#ou-trail-auth').startswith('待回执'), text(page, '#ou-trail-pay'), text(page, '#ou-trail-released')))
    shot(page, 'iphone_city_manager_signed_trail')

    # ── 美顾越权：绕过页面，直接调写入网关 ──
    relogin(page, 'SIM-BA-01')
    rec('美顾的小区投资页没有签认控件', 0, page.locator('[data-act="cm-sign"]').count())
    forged = page.evaluate("""() => { const L=OUApp.ledger, d=L.latest(e=>e.eventType==='decision'&&e.payload.state!=='approved')[0];
      const s=L.sign({person:'SIM-BA-01'}, d.sourceLine, '2026-12-06');  // 尚未签认的那条（缺依据）
      const e=OUCore.clone(d); e.sourceLine='FORGED'; e.actorRole='美顾'; e.actorPerson='SIM-BA-01'; e.version=1; e.previousRef=null;
      const w=L.write({person:'SIM-BA-01'}, e);
      const fake=OUCore.clone(d); fake.sourceLine='FORGED2'; fake.version=1; fake.previousRef=null;  // 冒用城市经理署名
      const w2=L.write({person:'SIM-BA-01'}, fake);
      return [s.reason, w.reason, w2.reason, L.moneyTrail(OUSandbox.CTX).released]; }""")
    rec('美顾越权签认／写决定／冒名均被网关拒绝，未放款', ['登录岗位无签认权', '登录岗位无此写权限（美顾 不能写 decision）', '登录岗位无此写权限（美顾 不能写 decision）', 0], forged)
    page.locator('#tab-xp').click()
    shot(page, 'iphone_meigu_audit_rejections')
    four = page.evaluate("() => Object.fromEntries(Object.entries(OUApp.ledger.fourBooks('SIM-L6-WSC','SIM-TGT-WSC')).map(([k,v])=>[k,v.length]))")
    rec('四账均可从同一原任务追到', True, all(v > 0 for v in four.values()))
    log.append({'step': '四账条数', 'actual': four})
    events = page.evaluate("() => OUApp.ledger.state.events")
    (OUT / 'ledger_events.json').write_text(json.dumps(events, ensure_ascii=False, indent=1), encoding='utf-8')

    # ══ 门店与人员两项增补：三组验收（从原小区投资页操作） ══
    # INF-XD／ICA 上报的巡店盘点快照（CloudBase mock，本机）：有货 ON、上架 OFF —— 直接引用，不要求一线重填
    page.evaluate("""() => localStorage.setItem('inf_cb_mock_inventory', JSON.stringify([{sku:'NJ-01',scope:{store:'SH_GT_CVS_001'},switches:{on_shelf:false,oos_flag:false,display_rate:false},ts:'2026-12-01T09:30:00+08:00',source_ref:{source:'sales_rep_input',submission_id:'SIM-SUB-01',raw_ref:'inf_cb_mock_inventory#0',app:'ica-v35'},reporter:{user_id:'E_SIM-BA-01',role:'ICA'}}]))""")
    relogin(page, 'SIM-CH-01')
    chain = lambda: {k: text(page, '#ou-chain-' + k) for k in ['where', 'next', 'pos']}
    page.locator('#ou-st-step').select_option('order'); page.locator('#ou-st-save').click()
    c1 = chain()
    rec('①-1 只有下单凭证：到货待核，下一步补到货凭证；引用 POS 6 行净销 1800', {'where': 'UNKNOWN（无库存观察）', 'next': '补到货凭证（实际到货待核）｜渠道负责人', 'pos': '6 行，净销 ¥1,800'}, c1)
    rec('①-1 到货一行显示无记录', True, '无记录' in text(page, '#ou-chain tr[data-step="arrival"]'))
    shot(page, 'iphone_store_1_order_only')
    page.locator('#ou-st-step').select_option('arrival'); page.locator('#ou-st-at').fill('2026-11-30T15:00'); page.locator('#ou-st-src').fill('SIM-RECEIPT-WSC-01'); page.locator('#ou-st-save').click()
    page.locator('#ou-st-snapshot').click()
    rec('①-2 引用巡店快照：货在后仓', True, msg(page).startswith('已引用巡店盘点快照 SIM-SUB-01：后仓'))
    relogin(page, 'SIM-OPS-01')
    for ln in ['PO-SIM-PO-WSC-01', 'ARR-SIM-PO-WSC-01']:
        page.locator(f'#ou-chain [data-act="ops-store-verify"][data-line="{ln}"]').click()
    c2 = chain()
    rec('①-2 到货已核＋货在后仓、货架缺货：下一步指向上架；净销不变', {'where': '后仓（货架缺货）', 'next': '上架（货在后仓、货架缺货）｜渠道负责人', 'pos': '6 行，净销 ¥1,800'}, c2)
    shot(page, 'iphone_store_2_backroom_next_shelf')
    relogin(page, 'SIM-CH-01')
    page.locator('#ou-st-step').select_option('shelf'); page.locator('#ou-st-at').fill('2026-12-01T11:00'); page.locator('#ou-st-qty').fill('12'); page.locator('#ou-st-src').fill('SIM-PHOTO-SHELF-01'); page.locator('#ou-st-save').click()
    rec('①-3 补上架凭证：位置更新为货架，待核实上架', {'where': '货架', 'next': '核实上架凭证｜区域销售运营', 'pos': '6 行，净销 ¥1,800'}, chain())
    relogin(page, 'SIM-OPS-01')
    page.locator('#ou-chain [data-act="ops-store-verify"][data-line="SHELF-SIM-PO-WSC-01"]').click()
    rec('①-3 上架已核：已核实到上架陈列；三次都是同一组 POS 原行，净销不增；进货／到货数量不计净销', ('上架陈列', '维持陈列，看动销｜美顾', '6 行，净销 ¥1,800', '24／24', '¥1,800'),
        (text(page, '#ou-chain-upto'), text(page, '#ou-chain-next'), text(page, '#ou-chain-pos'), text(page, '#ou-chain-qty'), text(page, '#ou-city')))
    shot(page, 'iphone_store_3_shelf_verified')
    # ② 人员：两场＋一场，重复提交，时段重叠
    def shift(person, ref, start, end):
        page.locator('#ou-sh-person').select_option(person); page.locator('#ou-sh-ref').fill(ref)
        page.locator('#ou-sh-start').fill(start); page.locator('#ou-sh-end').fill(end); page.locator('#ou-sh-save').click()
        return msg(page)
    shift('SIM-BA-01', 'SH-BA01-1201', '2026-12-01T10:00', '2026-12-01T13:00')
    shift('SIM-BA-01', 'SH-BA01-1202', '2026-12-02T10:00', '2026-12-02T13:00')
    shift('SIM-BA-02', 'SH-BA02-1202', '2026-12-02T14:00', '2026-12-02T18:00')
    staff = lambda: (text(page, '#ou-staff-emp'), text(page, '#ou-staff-visits'), text(page, '#ou-staff-hours'))
    rec('②-1 2 名员工、3 人次、10 小时', ('2', '3', '10 小时'), staff())
    rec('②-2 重复提交同一班次：判重复，不增', ('重复：同一来源行已收过，不重复入账', ('2', '3', '10 小时')), (shift('SIM-BA-01', 'SH-BA01-1202', '2026-12-02T10:00', '2026-12-02T13:00'), staff()))
    shift('SIM-BA-01', 'SH-BA01-1202-DUP', '2026-12-02T11:00', '2026-12-02T12:30')
    rec('②-3 同一时段另报：不增人数、人次、工时，列为待核', (('2', '3', '10 小时'), True), (staff(), '时段重叠，不重复累计' in text(page, '#ou-staff-overlaps')))
    shot(page, 'iphone_staff_2_people_3_visits')
    relogin(page, 'SIM-FIN-01')
    page.locator('#ou-labor-included').click()
    rec('②-4 外包费已含人工：投入仍 ¥180，人工不另计', ('已包含（COST-SHOPPER（外包促销服务费））', '¥0', '¥180'), (text(page, '#ou-labor-state'), text(page, '#ou-labor-counted'), text(page, '#ou-fin-cost')))
    page.locator('#ou-labor-separate').click()
    rec('②-5 更正为另行发生但凭证未核：不新增，列待核', ('另行发生（凭证待核）', '¥180', True), (text(page, '#ou-labor-state'), text(page, '#ou-fin-cost'), '人工费用 LABOR-WSC 是否计入（凭证待核）' in text(page, '#ou-missing')))
    page.locator('#ou-labor-verify').click()
    rec('②-6 独立已核凭证：只新增 120 一次（¥300）；更正保留原记录与原因', ('另行发生（已核）', '¥120', '¥300', True),
        (text(page, '#ou-labor-state'), text(page, '#ou-labor-counted'), text(page, '#ou-fin-cost'), 'v1 included → v2 separate ¥120（外包合同不含驻店人工，另有劳务费凭证） → v3 separate ¥120（劳务费凭证已核）' in text(page, '#ou-labor-history')))
    shot(page, 'iphone_labor_correction')
    # ③ 主管入口
    relogin(page, 'SIM-M')
    rec('③ 城市经理从原小区投资页看到门店缺口、实际用人、已核成本、待核项和候选动作',
        ('无（已核实到上架陈列）', '货架', '2 名员工 · 3 人次 · 10 小时', '¥300（人工：另行发生（已核））', True, '投资建议：停止原配置（对应「停止」）'),
        (text(page, '#ou-cand-store'), text(page, '#ou-cand-where'), text(page, '#ou-cand-staff'), text(page, '#ou-cand-cost'), '时段重叠 → 区域销售运营' in text(page, '#ou-cand-pending'), text(page, '#ou-cand-action')))
    rec('③ 原交易去重、决定历史仍可追溯', ('¥1,800', True), (text(page, '#ou-cm-city'), '当时系统建议：暂缓追加｜跨线或保本' in text(page, '#ou-cm-decisions')))
    shot(page, 'iphone_city_manager_store_staff_candidate')
    (OUT / 'ledger_events.json').write_text(json.dumps(page.evaluate("() => OUApp.ledger.state.events"), ensure_ascii=False, indent=1), encoding='utf-8')

    # ══ 城市经理建议一致性：两例页面回放 ══
    def three():
        return (text(page, '#ou-cm-notice').replace('建议：', ''), text(page, '#ou-cand-action').replace('投资建议：', '').split('（对应')[0], text(page, '#ou-cm-suggest').replace('系统建议：', '').split('（对应')[0],
                page.locator('input[name="ou-act"]:checked').get_attribute('value'))

    def decide(action, reason, amount):
        page.locator(f'input[name="ou-act"][value="{action}"]').check(); page.locator('#ou-cm-reason').fill(reason); page.locator('#ou-cm-amount').fill(amount)
        page.locator('#ou-cm-draft').click(); m = msg(page)
        line = page.evaluate("() => OUApp.ledger.decisionHistory(OUSandbox.CTX)[0].line")
        return m, line

    # 例①：重叠班次保留，独立人工凭证已核 → 三处同为「停止原配置」
    rec('一致①-1 首屏、候选卡、决定表单同为停止原配置，默认选中「停止」', ('停止原配置', '停止原配置', '停止原配置', 'stop'), three())
    rec('一致①-2 重叠班次列待核（不改变建议）→ 区域销售运营；净贡献 −100／−140', (True, '−100／−140'), ('不改变建议 待核：SIM-BA-01 班次 SH-BA01-1202-DUP 与 SH-BA01-1202 时段重叠 → 区域销售运营' in text(page, '#ou-missing'), text(page, '#ou-cm-gain')))
    shot(page, 'iphone_consistency_case1_stop')
    own1 = '停掉外包驻店，改由社区店主自陈列，下一档只保留 Brand 投入'
    m1, line1 = decide('adjust', own1, '120')
    rec('一致①-3 另选「调整」写本人理由并保存', '决定已保存，待签认：调整（另选，已记录本人理由与当时建议）', m1)
    page.reload(wait_until='domcontentloaded'); page.wait_for_selector('#ou-cm-decisions')
    h1 = text(page, f'#ou-cm-decisions [data-line="{line1}"]')
    rec('一致①-4 重开后历史还原：当时建议、依据（含重叠班次待核）、本人决定、理由', True, all(x in h1 for x in ['本人决定：调整 另选', '当时系统建议：停止原配置（净贡献 −100／−140', '当时依据：目标小区净销 ¥1,200，已投 ¥300，保本线 ¥350，人工 另行发生（已核）', '时段重叠｜区域销售运营', '理由：' + own1]))
    page.locator(f'#ou-cm-decisions [data-act="cm-sign"][data-line="{line1}"]').click()
    rec('一致①-5 签认后：同笔净销 1,800、人工计入 ¥120 一次、已释放 ¥0', ('模拟经营签认已记录；未触发预算授权与支付', '¥1,800', '¥120', '¥0'), (msg(page), text(page, '#ou-cm-city'), text(page, '#ou-labor-counted'), text(page, '#ou-trail-released')))
    shot(page, 'iphone_consistency_case1_history')
    # 例②：仅改变证据条件——人工凭证改回待核
    relogin(page, 'SIM-FIN-01')
    page.locator('#ou-labor-reason').fill('劳务费凭证金额与合同不符，退回重核'); page.locator('#ou-labor-separate').click()
    rec('一致②-1 财务：人工凭证改回待核，投入回到 ¥180', ('另行发生（凭证待核）', '¥180'), (text(page, '#ou-labor-state'), text(page, '#ou-fin-cost')))
    relogin(page, 'SIM-M')
    w = '暂缓追加｜跨线或保本；人工费用 LABOR-WSC 是否计入（凭证待核）｜财务核验岗'
    rec('一致②-2 三处同为暂缓追加，并列出待核原件与岗位；默认选中「先补证」', (w, w, w, 'wait'), three())
    rec('一致②-3 待核清单标明哪项影响建议', (True, True), ('影响建议 待核：人工费用 LABOR-WSC 是否计入（凭证待核） → 财务核验岗' in text(page, '#ou-missing'), '不计入时为「暂缓追加｜跨线或保本」，计入 ¥120 后为「停止原配置」' in text(page, '#ou-missing')))
    shot(page, 'iphone_consistency_case2_wait')
    own2 = 'O2O 复购已起，愿意再试一档，同时请财务三日内核劳务费凭证'
    m2, line2 = decide('repeat', own2, '180')
    rec('一致②-4 另选「同规模再试」写本人理由并保存', '决定已保存，待签认：同规模再试（另选，已记录本人理由与当时建议）', m2)
    page.reload(wait_until='domcontentloaded'); page.wait_for_selector('#ou-cm-decisions')
    h2 = text(page, f'#ou-cm-decisions [data-line="{line2}"]')
    rec('一致②-5 重开后历史还原：当时建议（暂缓追加＋人工待核）、依据、本人决定、理由', True, all(x in h2 for x in ['本人决定：同规模再试 另选', '当时系统建议：' + w, '已投 ¥180', '人工费用 LABOR-WSC 是否计入（凭证待核）｜财务核验岗（影响建议）', '理由：' + own2]))
    rec('一致②-6 例①的历史保持原样', True, '当时系统建议：停止原配置' in text(page, f'#ou-cm-decisions [data-line="{line1}"]'))
    page.locator(f'#ou-cm-decisions [data-act="cm-sign"][data-line="{line2}"]').click()
    rec('一致②-7 签认后：同笔净销 1,800、人工未核计入 ¥0、已释放 ¥0', ('模拟经营签认已记录；未触发预算授权与支付', '¥1,800', '¥0', '¥0'), (msg(page), text(page, '#ou-cm-city'), text(page, '#ou-labor-counted'), text(page, '#ou-trail-released')))
    shot(page, 'iphone_consistency_case2_history')

    # ══ 消体负责人一场（v0.2 CANDIDATE）：三例 ══
    BRAND = '六月鲜'
    dec0 = page.evaluate("() => OUApp.ledger.latest(e => e.eventType === 'decision').length")
    rcpt0 = page.evaluate("() => OUApp.ledger.latest(e => e.eventType === 'budgetReceipt').length")
    A = lambda k: text(page, '#ou-act-' + k)
    relogin(page, 'SIM-EL-01')
    rec('EL 原任务卡：分派给本人', True, '消体组：吴所村场次 SIM-ACT-WSC-01' in text(page, '#ou-el-task'))
    page.locator('#ou-el-accept').click()
    rec('①-1 消体负责人接单（本场唯一 A），现场售卖默认关闭', ('已接单：SIM-ACT-WSC-01（本场唯一 A：SIM-EL-01）', '已接单', '关闭（默认）'), (msg(page), A('state'), A('sale')))
    relogin(page, 'SIM-CH-01')
    page.locator('#ou-ch-channel').select_option('O2O'); page.locator('#ou-ch-node').select_option('SIM-WSC'); page.locator('#ou-ch-avail').select_option('available'); page.locator('#ou-ch-valid').fill('2026-12-31T23:59'); page.locator('#ou-ch-proof').fill('SIM-O2O-LISTING-01'); page.locator('#ou-ch-entry').fill('SIM-平台 → 吴所村社区店 → NJ-01'); page.locator('#ou-ch-delivery').check(); ch_save(page)
    page.locator('#ou-ch-channel').select_option('线下'); page.locator('#ou-ch-node').select_option('SIM-WSC'); page.locator('#ou-ch-avail').select_option('available'); page.locator('#ou-ch-valid').fill(''); ch_save(page)
    # 美顾：原 ICA → 路上 → 本场
    ica_login(page, 'SIM-BA-01')
    page.locator('#ou-ba-scene-exp').click(); rec('①-2 美顾记录本场居民选择（只体验、不领样、不跟进、不入会）', '已记录本场居民选择（不计销售）', msg(page))
    page.locator('#ou-ba-scene-deliver').click(); rec('①-3 美顾提交本人交付（本场）', '本人交付已提交（本场 SIM-ACT-WSC-01），待区域销售运营核对', msg(page))
    def rc(resp, stage, prompt, bans, brand, pans, point, planned, actual, proof='SIM-AUDIO'):
        page.locator('#ou-rc-resp').fill(resp); page.locator('#ou-rc-stage').select_option(stage); page.locator('#ou-rc-prompt').select_option(prompt)
        page.locator('#ou-rc-banswer').select_option(bans); page.locator('#ou-rc-brand').fill(brand); page.locator('#ou-rc-panswer').select_option(pans); page.locator('#ou-rc-point').fill(point)
        page.locator('#ou-rc-planned').fill(planned); page.locator('#ou-rc-actual').fill(actual); page.locator('#ou-rc-proof').fill(proof); page.locator('#ou-rc-save').click()
        return msg(page)
    rec('①-4 居民原话「我记得' + BRAND + '，特点想不起来」：品牌回忆出、卖点未回忆出', '已保存反馈 R-001：品牌 回忆出，卖点 未回忆出', rc('R-001', 'onSiteUnaided', 'unaided', 'named', BRAND, 'cannotRecall', '', '', '2026-12-01T11:05'))
    rec('①-4b 只说「记得品牌」未给名称：品牌 UNKNOWN', '已保存反馈 R-002：品牌 UNKNOWN，卖点 UNKNOWN', rc('R-002', 'onSiteUnaided', 'unaided', 'unnamed', '', 'none', '', '', '2026-12-01T11:10'))
    rec('①-4c 提示后作答不能记为当场无提示', '拒绝：提示后作答不能记为当场无提示', rc('R-004', 'onSiteUnaided', 'aided', 'named', BRAND, 'none', '', '', '2026-12-01T11:12'))
    rec('①-5 约定复访但未复访：两项 UNKNOWN', '已保存反馈 R-001：品牌 UNKNOWN，卖点 UNKNOWN', rc('R-001', 'followUp', 'unaided', 'none', '', 'none', '', '2026-12-09T15:00', ''))
    shot(page, 'iphone_EL1_meigu_scene_recall')
    relogin_mod = lambda pid: (mod_login(page, pid), page.locator('#tab-xm').click())
    relogin_mod('SIM-EL-01')
    page.locator('#ou-el-deliver').click(); rec('①-6 负责人提交本人交付（组织记录）', '本人交付已提交（本场 SIM-ACT-WSC-01），待区域销售运营核对', msg(page))
    selfv = page.evaluate("""() => { const C=OUSandbox.CTX; const e=OUCore.makeEvent({id:'SIM-SELF',sourceSystem:'SIM-OPSV',sourceLine:'VERA-SIM-ACT-WSC-01-SIM-EL-01',eventType:'delivery',context:Object.assign({},C),actorRole:'消体负责人',actorPerson:'SIM-EL-01',payload:{taskRef:C.task,personRef:'SIM-EL-01',orderRef:null,verdict:'verified',activityRef:'SIM-ACT-WSC-01'}}); return OUApp.ledger.write({person:'SIM-EL-01'},e).reason; }""")
    rec('①-7 负责人自验被网关拒绝（页面也无核验按钮）', ('不能核验交付（消体负责人 无核验权；负责人不得自验）', 0), (selfv, page.locator('[data-act="el-verify"]').count()))
    rec('①-7 可购：O2O 可购（e5dc1063：须兑现凭证、下单入口、地址核对）；线下缺有效期待核', (True, True), ('O2O → 吴所村社区店（占位门店）：可购' in A('avail'), '线下 → 吴所村社区店（占位门店）：待核（缺有效期）' in A('avail')))
    shot(page, 'iphone_EL1_owner_submitted')
    relogin_mod('SIM-OPS-01')
    for pid in ['SIM-BA-01', 'SIM-EL-01']:
        page.locator(f'#ou-act-deliveries [data-person="{pid}"] [data-v="verified"]').click()
    page.locator('#ou-act-recall [data-line="RC-R-001-ONSITE"] [data-act="el-recall-verify"]').click()
    rec('①-8 运营独立核验两位交付 → 场次完成；净销无新增', ('已核', '完成（已核交付推导）', '¥1,800', '1', '0份', '0', '0'), (A('state'), A('done'), text(page, '#ou-city'), A('visitors'), A('samples'), A('consents'), A('members')))
    ica_login(page, 'SIM-BA-01')
    rec('①-9 补一条有依据的复访（提示后）', '已保存反馈 R-001：品牌 回忆出，卖点 UNKNOWN', rc('R-001', 'followUp', 'aided', 'named', BRAND, 'named', '说是没有防腐剂', '2026-12-09T15:00', '2026-12-09T15:20', 'SIM-AUDIO-FU-R001'))
    relogin_mod('SIM-OPS-01')
    page.locator('#ou-act-recall [data-line="RC-R-001-FU"] [data-act="el-recall-verify"]').click()
    fu = text(page, '#ou-act-recall [data-line="RC-R-001-FU"]'); on = text(page, '#ou-act-recall [data-line="RC-R-001-ONSITE"]')
    rec('①-9 复访另行显示时点与两个结果（运营核定卖点）；当场记录不被覆盖', (True, True, True), ('实际 12-09 15:20，提示后）：品牌 回忆出，卖点 回忆出 已核' in fu, '（3 版）' in fu, '当场无提示：品牌 回忆出，卖点 未回忆出 已核' in on))
    shot(page, 'iphone_EL1_ops_verified_followup')
    while page.locator('#ou-act-recall [data-act="el-recall-withdraw"]').count():
        page.locator('#ou-act-recall [data-act="el-recall-withdraw"]').first.click()
    rr = text(page, '#ou-act-recall')
    rec('①-10 撤去全部反馈：结果均 UNKNOWN；已核活动交付仍完成', (True, '完成（已核交付推导）'), ('回忆出' not in rr.replace('未回忆出', '') and '未回忆出' not in rr, A('done')))
    shot(page, 'iphone_EL1_feedback_withdrawn')
    # ② 购买与活动归属
    relogin_mod('SIM-EL-01')
    page.locator('#ou-el-attr').click(); rec('②-1 负责人提议关联（待核）', '已提议关联，待区域销售运营核定', msg(page))
    rec('②-1 关联待核：本场 ¥0；O2O 渠道净销 ¥700', ('¥0', '¥700'), (A('attributed'), A('channel')))
    relogin_mod('SIM-OPS-01')
    page.locator('#ou-act-attr [data-act="el-attr"][data-v="verified"]').click()
    rec('②-2 运营核定：本场归属 ¥700；渠道净销仍 ¥700', ('¥700', '¥700', '¥1,800'), (A('attributed'), A('channel'), text(page, '#ou-city')))
    page.locator('#ou-act-attr [data-act="el-attr"][data-v="withdrawn"]').click()
    rec('②-3 撤证：本场行转待核，¥700 移出本场已核；渠道净销仍 ¥700', (True, '¥0', '¥700'), ('待核（已撤证）' in A('attr'), A('attributed'), A('channel')))
    page.locator('#ou-ops-resend').click()
    rec('②-4 POS 重送不增账', ('整批重送 · 导入 7 行：新入账 0，重复 7，同键异值 0，拒绝 0', '¥1,800', '¥700'), (msg(page), text(page, '#ou-city'), A('channel')))
    shot(page, 'iphone_EL2_attribution')
    # ③ 现场售卖逐笔
    relogin_mod('SIM-EL-01')
    def sale(appr, place, sold):
        page.locator('#ou-el-appr').fill(appr); page.locator('#ou-el-splace').fill(place); page.locator('#ou-el-sold').fill(sold); page.locator('#ou-el-sale').click(); return msg(page)
    PL = 'SIM-PLACE-WSC-SQ'
    rec('③-1 默认关闭：无授权凭证 → 拒绝', '拒绝：现场售卖默认关闭：无授权凭证', sale('', PL, '2026-12-01T11:30'))
    relogin_mod('SIM-AUTHZ-01')
    def appr(ref, act, issued):
        page.locator('#ou-az-ref').fill(ref); page.locator('#ou-az-act').fill(act); page.locator('#ou-az-issued').fill(issued); page.locator('#ou-az-save').click(); return msg(page)
    rec('③-2 授权管理岗登记三条模拟授权', ['已登记模拟授权 SIM-SALE-AUTH-LATE', '已登记模拟授权 SIM-SALE-AUTH-OTHER', '已登记模拟授权 SIM-SALE-AUTH-OK'],
        [appr('SIM-SALE-AUTH-LATE', 'SIM-ACT-WSC-01', '2026-12-01T12:00'), appr('SIM-SALE-AUTH-OTHER', 'SIM-ACT-OTHER', '2026-11-30T18:00'), appr('SIM-SALE-AUTH-OK', 'SIM-ACT-WSC-01', '2026-11-30T18:00')])
    relogin_mod('SIM-EL-01')
    page.locator('#ou-el-appr').fill('SIM-SALE-AUTH-OK'); page.locator('#ou-el-open').click()
    rec('③-3 负责人引用有效授权开启本场', ('本场已引用模拟授权开启现场售卖：SIM-SALE-AUTH-OK', '已开启（模拟授权 SIM-SALE-AUTH-OK）'), (msg(page), A('sale')))
    rec('③-4 事后签发 → 拒绝', '拒绝：授权须早于交易（签发 2026-12-01T12:00:00+08:00，交易 2026-12-01T11:30:00+08:00）', sale('SIM-SALE-AUTH-LATE', PL, '2026-12-01T11:30'))
    rec('③-5 错场 → 拒绝', '拒绝：错场：授权不属于本场', sale('SIM-SALE-AUTH-OTHER', PL, '2026-12-01T11:30'))
    rec('③-5b 错地点 → 拒绝', '拒绝：错地点：授权地点为 SIM-PLACE-WSC-SQ', sale('SIM-SALE-AUTH-OK', 'SIM-PLACE-ELSEWHERE', '2026-12-01T11:30'))
    rec('③-6 过期 → 拒绝', '拒绝：不在授权有效时段（已过期或未生效）', sale('SIM-SALE-AUTH-OK', PL, '2026-12-01T17:30'))
    rec('③-7 有效事前模拟授权 → 允许模拟交易（待 POS 原行，不计净销）', ('模拟交易已记录（待 POS 原行，不计净销）', True), (sale('SIM-SALE-AUTH-OK', PL, '2026-12-01T11:30'), '模拟交易已记录，待 POS 原行（不计净销）' in A('sales')))
    shot(page, 'iphone_EL3_sale_allowed')
    relogin_mod('SIM-AUTHZ-01')
    page.locator('#ou-az-list [data-appr="SIM-SALE-AUTH-OK"] [data-act="az-revoke"]').click()
    rec('③-8 撤销授权（原记录保留）', '已撤销模拟授权 SIM-SALE-AUTH-OK（原记录保留）', msg(page))
    relogin_mod('SIM-EL-01')
    rec('③-8 撤销后下一笔 → 拒绝；本场显示关闭', ('拒绝：授权已撤销', '关闭（默认）'), (sale('SIM-SALE-AUTH-OK', PL, '2026-12-01T12:00'), A('sale')))
    shot(page, 'iphone_EL3_revoked_rejected')
    relogin_mod('SIM-M')
    rec('③-9 城市经理读本场核验结果；本场前后不生成新的预算回执、预算释放或下一档决定', ('完成（已核交付推导）', '¥0', '¥1,800', dec0, rcpt0),
        (A('done'), text(page, '#ou-trail-released'), text(page, '#ou-cm-city'), page.evaluate("() => OUApp.ledger.latest(e => e.eventType === 'decision').length"), page.evaluate("() => OUApp.ledger.latest(e => e.eventType === 'budgetReceipt').length")))
    shot(page, 'iphone_EL_city_manager_reads')
    (OUT / 'ledger_events.json').write_text(json.dumps(page.evaluate("() => OUApp.ledger.state.events"), ensure_ascii=False, indent=1), encoding='utf-8')

    # ── iPad 竖／横：美顾（原 ICA）与城市经理，各看首屏、详情展开、证据提交、角色切换 ──
    state = phone.storage_state()
    for dev in ['iPad Pro 11', 'iPad Pro 11 landscape']:
        ctx = browser.new_context(**p.devices[dev], storage_state=state)
        ctx.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        tagname = dev.replace(' ', '_')
        ica_login(pg, 'SIM-BA-01'); shot(pg, tagname + '_ICA_meigu_first_screen', full=False)
        pg.locator('#ou-exp-taste').fill('12'); pg.locator('#ou-exp-consent').fill('0'); pg.locator('#ou-exp-save').click()
        rec(dev + ' 美顾证据提交', True, msg(pg).startswith('体验已保存')); shot(pg, tagname + '_ICA_meigu_evidence_submitted')
        mod_login(pg, 'SIM-M'); shot(pg, tagname + '_city_manager_first_screen', full=False)
        pg.locator('#tab-xl').click(); pg.locator('#ou-books summary').first.click()
        rec(dev + ' 城市经理详情展开（四账）', True, pg.locator('#ou-books details[open]').count() == 1); shot(pg, tagname + '_city_manager_books_expanded')
        relogin(pg, 'SIM-BA-01'); rec(dev + ' 角色切换到美顾', '美顾', text(pg, '#who').split(' · ')[0]); shot(pg, tagname + '_role_switch_meigu', full=False)
        ctx.close()

    rec('页面脚本错误', [], errors)
    browser.close()

res = {'classification': 'ASSUMPTION', 'device': 'Playwright Chromium 设备仿真（iPhone 13；iPad Pro 11 竖／横）——模拟器测试，非 Safari 引擎、非真机',
       'base': BASE, 'pages': [ICA_PAGE, MOD_PAGE], 'ranAt': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'passed': sum(1 for x in log if x.get('pass')), 'steps': log, 'screenshots': shots}
(OUT / 'e2e_result.json').write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding='utf-8')
print(json.dumps({'passed': res['passed'], 'screenshots': len(shots)}, ensure_ascii=False))
