"""吴所村 v0.2 · 路上 → 吴所村 → 接单 → 刷新 → 另一角色核对 → 造数 → 周边店／活动／区域投入明细（设备仿真）。
用法：python3 -I e2e_wsc_v02.py <BASE_URL> <输出目录> [设备名，默认 'iPad Pro 11']
仿真不能替代 iPad Safari 真机；真机记录另填。金额 ASSUMPTION。"""
import json, os, sys
from playwright.sync_api import sync_playwright, expect

BASE, OUT = sys.argv[1].rstrip('/'), sys.argv[2]
DEVICE = sys.argv[3] if len(sys.argv) > 3 else 'iPad Pro 11'
WSC, MOD = os.environ.get('OU_WSC_PAGE', 'ica-v35-wsc-sandbox.html'), os.environ.get('OU_MOD_PAGE', 'ou-community-invest.html')
os.makedirs(OUT, exist_ok=True)
steps, shots = [], 0


def rec(step, expected, actual):
    if expected != actual:
        raise AssertionError(f'{step}: expected {expected!r}, got {actual!r}')
    steps.append({'step': step, 'expected': expected, 'actual': actual})


def shot(page, name, full=False):
    global shots
    shots += 1
    page.screenshot(path=os.path.join(OUT, f'{shots:02d}_{name}.png'), full_page=full)


def open_lead(page, who='SIM-EL-01'):
    """路上 → 吴所村：用当前沙箱岗位登录打开；登录工号不是 who 时先切换（复用岗位登录会话）。"""
    page.goto(f'{BASE}/{WSC}', wait_until='domcontentloaded')
    page.locator('#openExperienceLead').click()
    expect(page.locator('#experienceLead')).to_be_visible()
    if page.locator('#leadSwitch').is_visible() and who not in page.locator('#leadIdentity').inner_text():
        page.locator('#leadSwitch').click()
    if page.locator('#leadLogin').is_visible():
        page.locator('#leadLoginId').fill(who); page.locator('#leadLoginGo').click()
    expect(page.locator('#leadIdentity')).to_contain_text('当前登录 ' + who)
    expect(page.locator('#leadTask')).to_be_visible()
    page.locator('#leadTask > summary').click()


def mod_login(page, login_id):
    page.goto(f'{BASE}/{MOD}', wait_until='domcontentloaded')
    page.wait_for_function("document.getElementById('who') && document.getElementById('who').textContent!==''")
    if not page.locator('#login').is_visible() and login_id not in page.locator('#who').inner_text():
        page.locator('#tab-xp').click(); page.locator('#ou-logout').click()
    if page.locator('#login').is_visible():
        page.locator('#loginId').fill(login_id); page.locator('#loginGo').click()
    expect(page.locator('#login')).to_be_hidden()


def stage(page, want):
    """物料交接走 Web Locks（异步）后整页重载：等账本里交接阶段到位再继续。"""
    page.wait_for_function("(w)=>{try{const s=JSON.parse(localStorage.getItem('ou_ica_community_v1_1')).snapshots||{};return (s['SIM-WSC-M01-HANDOFF']||{}).stage===w}catch(e){return false}}", arg=want)
    page.wait_for_load_state('domcontentloaded')


def open_route(page, host, target):
    """点周边店：在原购买路径图上点该店，展开它的明细。"""
    d = host.locator('details').filter(has=page.locator(f'[data-inv-target="{target}"]')).first
    d.locator('summary').first.click()
    expect(d.locator(f'[data-inv-target="{target}"]')).to_be_visible()


def coverage(page):
    page.goto(f'{BASE}/{WSC}', wait_until='domcontentloaded')
    page.locator('#wsc-coverage > summary').click()
    host = page.locator('[data-purchase-map="road"]')
    expect(host.locator('.wsc-inv-area')).to_be_visible()
    return host


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(**p.devices[DEVICE])
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'{BASE}/{WSC}', wait_until='domcontentloaded')
    page.evaluate('localStorage.clear()')

    # ── ① 原「路上」首屏不变：原 V3.5 卡片与底部四个 Tab 仍在 ──
    page.goto(f'{BASE}/{WSC}', wait_until='domcontentloaded')
    rec('① 原路上首屏：底部 4 个原 Tab、原今日赚钱条仍在', (4, True), (page.locator('.tabbar .tab').count(), page.locator('#todayEarn').is_visible()))
    shot(page, 'road_original_first_screen')

    # ── ② 先以区域销售运营登录：看得到任务、不能代接；网关也拒绝代写 ──
    page.locator('#openExperienceLead').click()
    rec('② 未登录：要求先用沙箱工号登录', (True, '请先用沙箱工号登录，确认接单人是本人。'), (page.locator('#leadLogin').is_visible(), page.locator('#leadIdentity').inner_text()))
    page.keyboard.press('Escape')
    open_lead(page, 'SIM-OPS-01')
    rec('② 区域销售运营：不能代接（无接单按钮，提示不能代接）', (False, '尚未接单 · 当前 SIM-OPS-01（区域销售运营）不能代接'), (page.locator('#acceptLeadTask').is_visible(), page.locator('#leadReceipt').inner_text()))
    forced = page.evaluate("""() => { const L=OUCore.createLedger({load:()=>JSON.parse(localStorage.getItem('ou_ica_community_v1_1')),save:v=>localStorage.setItem('ou_ica_community_v1_1',JSON.stringify(v))},{roster:OUSandbox.ROSTER});
      const A=OUSandbox.ACTIVITY, e=OUCore.makeEvent({id:'FORCED',sourceSystem:'SIM-ICA',sourceLine:'ACT-WSC-01',eventType:'activity',context:Object.assign({},OUSandbox.CTX),actorRole:'区域销售运营',actorPerson:'SIM-OPS-01',observedAt:OUCore.nowIso(),
      payload:{activityRef:A.ref,ownerPersonRef:'SIM-EL-01',theme:A.theme,brandRef:A.brandRef,sellingPoint:A.sellingPoint,placeRef:A.placeRef,scheduledAt:A.scheduledAt,sandboxSaleApprovalRef:null}});
      const r=L.write({person:'SIM-OPS-01'},e); return [r.result, r.reason]; }""")
    rec('② 区域销售运营强行代写接单 → 网关拒绝', ['REJECTED', '登录岗位无此写权限（区域销售运营 不能写 activity）'], forced)
    shot(page, 'lead_ops_cannot_accept')

    # ── ③ 换消体负责人登录 → 接本人获派的任务 ──
    open_lead(page, 'SIM-EL-01')
    rec('③ 当前登录 SIM-EL-01 · 消体负责人', True, page.locator('#leadIdentity').inner_text().startswith('当前登录 SIM-EL-01 · 消体负责人'))
    expect(page.locator('#acceptLeadTask')).to_be_visible()
    shot(page, 'lead_before_accept')
    page.locator('#acceptLeadTask').click()
    expect(page.locator('#leadReceipt')).to_contain_text('已接单')
    rec('③ 接单回执：本人 SIM-EL-01 · 原任务 SIM-L6-WSC', '已接单 · 本人 SIM-EL-01 · SIM-L6-WSC', page.locator('#leadReceipt').inner_text())
    act = page.evaluate("JSON.parse(localStorage.getItem('ou_ica_community_v1_1')).events.filter(e=>e.eventType==='activity').map(e=>[e.payload.activityRef,e.payload.ownerPersonRef,e.actorPerson,e.version])")
    rec('③ 账本：活动 SIM-ACT-WSC-01 一条，负责人＝写入人＝当前登录 SIM-EL-01', [['SIM-ACT-WSC-01', 'SIM-EL-01', 'SIM-EL-01', 1]], act)
    shot(page, 'lead_accepted')

    # ── ④ 刷新重开：仍是当前登录本人、已接单，不重复接单 ──
    page.reload(wait_until='domcontentloaded')
    page.locator('#openExperienceLead').click()
    rec('④ 刷新后登录保持：当前登录 SIM-EL-01，无需再登录', (False, True), (page.locator('#leadLogin').is_visible(), page.locator('#leadIdentity').inner_text().startswith('当前登录 SIM-EL-01')))
    page.locator('#leadTask > summary').click()
    expect(page.locator('#leadReceipt')).to_contain_text('已接单')
    rec('④ 刷新后仍为本人已接单；接单按钮隐藏；活动仍 1 条', ('已接单 · 本人 SIM-EL-01 · SIM-L6-WSC', False, 1),
        (page.locator('#leadReceipt').inner_text(), page.locator('#acceptLeadTask').is_visible(), page.evaluate("JSON.parse(localStorage.getItem('ou_ica_community_v1_1')).events.filter(e=>e.eventType==='activity').length")))
    shot(page, 'lead_after_reload')

    # ── ④b 换区域销售运营：查到同一负责人，只读、不能代接 ──
    open_lead(page, 'SIM-OPS-01')
    rec('④b 区域销售运营：同一负责人 SIM-EL-01，只读、无接单按钮', ('已由负责人接单 · SIM-EL-01 · SIM-L6-WSC · 当前 SIM-OPS-01（区域销售运营）只读', False),
        (page.locator('#leadReceipt').inner_text(), page.locator('#acceptLeadTask').is_visible()))
    shot(page, 'lead_ops_sees_owner')
    mod_login(page, 'SIM-OPS-01')
    body = page.locator('body').inner_text()
    rec('④b 小区投资页（同一登录）也显示负责人 SIM-EL-01', True, 'SIM-EL-01' in body)

    # ── ⑤ 造数（签发任务书第 1 组）：财务 80／60／40；Trade 中门店陈列 20；本场样品 8 已含 ──
    mod_login(page, 'SIM-FIN-01')
    page.locator('#ou-fin-save').click()
    expect(page.locator('#ou-msg')).to_contain_text('已登记')
    page.locator('#ou-sh-parent').select_option('COST-TRADE'); page.locator('#ou-sh-node').select_option('SIM-WSC')
    page.locator('#ou-sh-channel').select_option('线下'); page.locator('#ou-sh-purpose').select_option('陈列')
    page.locator('#ou-sh-amount').fill('20'); page.locator('#ou-sh-payer').select_option('公司'); page.locator('#ou-sh-save').click()
    expect(page.locator('#ou-msg')).to_contain_text('份额已登记')
    # 超分摊退回：再给测试乙店登记 45（20＋45＞60）
    page.locator('#ou-sh-node').select_option('SIM-TEST-STORE-B'); page.locator('#ou-sh-amount').fill('45'); page.locator('#ou-sh-proof').fill('SIM-陈列费凭证-B-01'); page.locator('#ou-sh-save').click()
    expect(page.locator('#ou-msg')).to_contain_text('超分摊')
    rec('⑤ 超分摊在写入时退回，页面给出原因', True, '退回写入方' in page.locator('#ou-msg').inner_text())
    shot(page, 'fin_share_registered_over_rejected')
    # 样品：消体负责人提交实耗 → 运营核对 → 财务选「已含」凭证
    open_lead(page, 'SIM-EL-01')
    m = page.locator('#materialEntry')
    m.locator('input[name=line]').fill('SIM-领退存明细-01')
    for k, v in [('issue', '3'), ('returned', '0'), ('balance', '1'), ('loss', '0')]:
        m.locator(f'input[name={k}]').fill(v)
    m.locator('[data-material=submit]').click(); stage(page, 'submitted')
    mod_login(page, 'SIM-OPS-01')
    page.locator('[data-material=verify]').click(); stage(page, 'checked')
    mod_login(page, 'SIM-FIN-01')
    page.locator('select[name=voucher]').select_option('SIM-费用原件-内含#1'); page.locator('[data-material=finance]').click(); stage(page, 'settled')
    mod_login(page, 'SIM-FIN-01')
    rec('⑤ 物料凭证已确认（已含在原 Shopper）', True, '费用已确认' in page.locator('body').inner_text())

    # ── ⑥ 路上 → 吴所村：活动、周边店、区域同一组数（第 1 组：180／28／152） ──
    open_lead(page, 'SIM-EL-01')
    rec('⑥ 活动：动销 ¥8 · Shopper · 已归属（已含在原 COST-SHOPPER）', True, all(x in page.locator('#leadInvestment').inner_text() for x in ['¥8', 'Shopper', '已归属', '已含在原 COST-SHOPPER']))
    shot(page, 'lead_activity_investment')
    host = coverage(page)
    wsc = host.locator('[data-inv-target="node:SIM-WSC:线下"]')
    open_route(page, host, 'node:SIM-WSC:线下')
    rec('⑥ 周边店（到店·吴所村社区店）陈列 ¥20 · Trade · 已归属，凭证可见', True, all(x in wsc.inner_text() for x in ['¥20', 'Trade', '已归属', 'SIM-陈列费凭证-WSC-01']))
    rec('⑥ 同店进货、动销无明细显示待核', ('待核（无明细）', '待核（无明细）'), (wsc.locator('[data-purpose=进货]').locator('.wsc-inv-empty').inner_text(), wsc.locator('[data-purpose=动销]').locator('.wsc-inv-empty').inner_text()))
    area = host.locator('.wsc-inv-area').inner_text()
    rec('⑥ 区域：Brand 80＋Trade 60＋Shopper 40＝180；已归属 28 · 待归属 152', (True, True), ('Brand ¥80 ＋ Trade ¥60 ＋ Shopper ¥40 ＝ ¥180' in area, '已归属 ¥28 · 待归属 ¥152' in area))
    open_route(page, host, 'node:SIM-O2O-HUB:O2O')
    o2o = host.locator('[data-inv-target="node:SIM-O2O-HUB:O2O"]').inner_text()
    rec('⑥ 切到 O2O（前置仓）：不带出这 20 元', (False, True), ('¥20' in o2o, '暂无已核投入' in o2o))
    rec('⑥ 测试乙店（超分摊已退回）：图中不出现', 0, host.locator('[data-inv-target^="node:SIM-TEST-STORE-B"]').count())
    shot(page, 'road_store_and_area_investment', full=True)

    # ── ⑦ 撤回店别证明：区域仍 180，门店待核，已归属 8、待归属 172 ──
    mod_login(page, 'SIM-FIN-01')
    page.locator('[data-share="ALLOC-SIM-WSC-线下-COST-TRADE"] [data-act=fin-share-withdraw]').click()
    expect(page.locator('#ou-msg')).to_contain_text('已撤回店别证明')
    host = coverage(page)
    area = host.locator('.wsc-inv-area').inner_text()
    open_route(page, host, 'node:SIM-WSC:线下')
    wsc = host.locator('[data-inv-target="node:SIM-WSC:线下"]').inner_text()
    rec('⑦ 撤证后：区域 180；已归属 8 · 待归属 172；门店显示依据已撤待核，旧证据可追溯', (True, True, True, True),
        ('＝ ¥180' in area, '已归属 ¥8 · 待归属 ¥172' in area, '归属依据已撤，待核' in wsc, '旧证据 SIM-陈列费凭证-WSC-01' in wsc))
    shot(page, 'road_after_withdraw', full=True)
    rec('无页面脚本错误', [], errors)
    b.close()

json.dump({'device': DEVICE, 'passed': len(steps), 'screenshots': shots, 'steps': steps}, open(os.path.join(OUT, 'e2e_wsc_v02_result.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({'device': DEVICE, 'passed': len(steps), 'screenshots': shots}, ensure_ascii=False))
