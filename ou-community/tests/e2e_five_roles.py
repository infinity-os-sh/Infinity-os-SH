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
    page.locator('#ou-ch-channel').select_option('线下'); page.locator('#ou-ch-node').select_option('SIM-WSC'); page.locator('#ou-ch-save').click()
    page.locator('#ou-ch-channel').select_option('O2O'); page.locator('#ou-ch-node').select_option('SIM-WSC'); page.locator('#ou-ch-proof').fill('SIM-RES-O2O-01'); page.locator('#ou-ch-save').click()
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
    rec('FIN 共享陈列费：分摊 120＋90，余额 90，合计＝原费用 300', ('¥300', '¥90', '¥300', '平衡'), tuple(text(page, '#ou-alloc-' + k) for k in ['total', 'rest', 'sum', 'state']))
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
