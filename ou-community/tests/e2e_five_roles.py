"""
ICA 小区投资 v1.1 · 五岗端到端（从正常页面入口操作）
运行：python3 -I ou-community/tests/e2e_five_roles.py <base_url> <输出目录>
设备：Playwright Chromium + iPhone 13 / iPad Pro 11（竖、横）设备仿真 —— 属模拟器测试，不是 Safari 引擎，不是真机。
数据：全部 ASSUMPTION（沙箱底账存浏览器本机 localStorage）。
"""
import json, sys, time, pathlib
from playwright.sync_api import sync_playwright, expect

BASE, OUT = sys.argv[1].rstrip('/'), pathlib.Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
log, shots = [], []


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
    page.goto(f'{BASE}/ica-v35-0601-wired.html', wait_until='domcontentloaded')
    page.locator('#icaCbId').fill(login_id)
    page.locator('#icaCbGo').click()
    expect(page.locator('#ouIcaTask')).to_be_visible()


def mod_login(page, login_id, tab=None):
    page.goto(f'{BASE}/ou-community-invest.html' + (f'?tab={tab}' if tab else ''), wait_until='domcontentloaded')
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
    page.locator('#ou-fake-receipt').click()
    rec('FIN 业务端冒写预算回执被拒', '拒绝：非预算来源', msg(page))

    # ── ⑤ 城市经理：第一屏 → 决定 → 签认；越权／过期／超限／缺依据 ──
    relogin(page, 'SIM-M')
    rec('CM 第一屏：已投、已核、净贡献、保本、建议', ('¥180', '¥1,200', '¥400', '¥1,800', '0', '+20／−20', '¥650'),
        tuple(text(page, '#ou-cm-' + k) for k in ['cost', 'matched', 'pending', 'city', 'unverified', 'gain', 'line']))
    rec('CM 建议为暂缓追加', '建议：暂缓追加｜跨线或保本', text(page, '#ou-cm-notice'))
    shot(page, 'iphone_city_manager_first_screen')

    def draft(action, amount='180', basis=None, auth='SIM-AUTH'):
        page.locator(f'input[name="ou-act"][value="{action}"]').check()
        page.locator('#ou-cm-amount').fill(amount); page.locator('#ou-cm-auth').fill(auth)
        if basis is not None: page.locator('#ou-cm-basis').fill(basis)
        page.locator('#ou-cm-draft').click()
        return page.locator('[data-act="cm-sign"]').first

    def fix(name):
        page.locator('#tab-xp').click(); page.locator('#ou-fix-' + name).click(); page.locator('#tab-xm').click()

    fix('expired'); draft('repeat').click()
    rec('CM 授权过期不能形成有效批准', '不能形成有效批准：授权无效或过期', msg(page))
    fix('cap100'); page.locator('[data-act="cm-sign"]').first.click()
    rec('CM 超限不能形成有效批准', '不能形成有效批准：超过授权限额', msg(page))
    fix('normal'); page.locator('#tab-xm').click()
    # 缺签认依据：另存一条依据为空的决定
    page.locator('#ou-cm-basis').fill(''); page.locator('#ou-cm-draft').click()
    page.locator('#ou-cm-decisions [data-act="cm-sign"]').first.click()
    rec('CM 缺签认依据不能形成有效批准', '不能形成有效批准：缺签认依据', msg(page))
    shot(page, 'iphone_city_manager_rejections')
    # 正向：最早那条（依据齐全）在当前授权下签认
    page.locator('#ou-cm-decisions [data-act="cm-sign"]').last.click()
    rec('CM 正向模拟经营签认', '模拟经营签认已记录；未触发预算授权与支付', msg(page))
    rec('CM 决定／授权／支付分别记录且未放款', (True, True, '无：未发生实际支付', '¥0'),
        ('同规模再试（模拟签认）' in text(page, '#ou-trail-decision'), text(page, '#ou-trail-auth').startswith('待回执'), text(page, '#ou-trail-pay'), text(page, '#ou-trail-released')))
    shot(page, 'iphone_city_manager_signed_trail')

    # ── 美顾越权：绕过页面，直接调写入网关 ──
    relogin(page, 'SIM-BA-01')
    rec('美顾的小区投资页没有签认控件', 0, page.locator('[data-act="cm-sign"]').count())
    forged = page.evaluate("""() => { const L=OUApp.ledger, d=L.latest(e=>e.eventType==='decision'&&e.payload.state!=='approved')[0];
      const s=L.sign({person:'SIM-BA-01'}, d.sourceLine, '2026-12-06');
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
       'base': BASE, 'ranAt': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'passed': sum(1 for x in log if x.get('pass')), 'steps': log, 'screenshots': shots}
(OUT / 'e2e_result.json').write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding='utf-8')
print(json.dumps({'passed': res['passed'], 'screenshots': len(shots)}, ensure_ascii=False))
