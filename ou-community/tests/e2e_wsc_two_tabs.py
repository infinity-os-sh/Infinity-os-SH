"""吴所村 v0.2 · 跨标签页换岗回归（设备仿真，同一浏览器上下文共享本机存储）。
甲页：吴所村测试页「路上 → 吴所村」弹窗；乙页：小区投资页岗位登录。
用法：python3 -I e2e_wsc_two_tabs.py <BASE_URL> <输出目录> [设备名，默认 'iPad Pro 11']"""
import json, os, sys
from playwright.sync_api import sync_playwright, expect

BASE, OUT = sys.argv[1].rstrip('/'), sys.argv[2]
DEVICE = sys.argv[3] if len(sys.argv) > 3 else 'iPad Pro 11'
WSC, MOD = os.environ.get('OU_WSC_PAGE', 'ica-v35-wsc-sandbox.html'), os.environ.get('OU_MOD_PAGE', 'ou-community-invest.html')
os.makedirs(OUT, exist_ok=True)
steps, shots = [], 0
ACTS = "JSON.parse(localStorage.getItem('ou_ica_community_v1_1')||'{\"events\":[]}').events.filter(e=>e.eventType==='activity').map(e=>[e.payload.ownerPersonRef,e.actorPerson])"


def rec(step, expected, actual):
    if expected != actual:
        raise AssertionError(f'{step}: expected {expected!r}, got {actual!r}')
    steps.append({'step': step, 'expected': expected, 'actual': actual})


def shot(page, name):
    global shots
    shots += 1
    page.screenshot(path=os.path.join(OUT, f'{shots:02d}_{name}.png'))


def b_login(b, who):
    """乙页：小区投资页切换岗位（先退出再登录）。"""
    b.bring_to_front()
    b.goto(f'{BASE}/{MOD}', wait_until='domcontentloaded')
    b.wait_for_function("document.getElementById('who') && document.getElementById('who').textContent!==''")
    if not b.locator('#login').is_visible():
        b.locator('#tab-xp').click(); b.locator('#ou-logout').click()
    expect(b.locator('#login')).to_be_visible()
    if who:
        b.locator('#loginId').fill(who); b.locator('#loginGo').click()
        expect(b.locator('#login')).to_be_hidden()


def a_state(a):
    return {'who': a.locator('#leadIdentity').inner_text(), 'accept': a.locator('#acceptLeadTask').is_visible(),
            'receipt': a.locator('#leadReceipt').inner_text(), 'notice': a.locator('#leadNotice').inner_text(),
            'login': a.locator('#leadLogin').is_visible(), 'acts': a.evaluate(ACTS)}


with sync_playwright() as p:
    br = p.chromium.launch()
    ctx = br.new_context(**p.devices[DEVICE])
    a = ctx.new_page(); errors = []
    a.on('pageerror', lambda e: errors.append(str(e)))
    a.goto(f'{BASE}/{WSC}', wait_until='domcontentloaded'); a.evaluate('localStorage.clear()')
    a.goto(f'{BASE}/{WSC}', wait_until='domcontentloaded')
    b = ctx.new_page()

    # ① 甲页：消体负责人打开待接任务
    a.bring_to_front()
    a.locator('#openExperienceLead').click()
    a.locator('#leadLoginId').fill('SIM-EL-01'); a.locator('#leadLoginGo').click()
    a.locator('#leadTask > summary').click()
    expect(a.locator('#acceptLeadTask')).to_be_visible()
    rec('① 甲：当前登录 SIM-EL-01，任务待接（有接单按钮），无活动', (True, True, []), (a_state(a)['who'].startswith('当前登录 SIM-EL-01'), a_state(a)['accept'], a_state(a)['acts']))
    shot(a, 'A_lead_pending')

    # ② 乙页切换为区域销售运营 → 回到甲页：显示运营只读，任务仍待接
    b_login(b, 'SIM-OPS-01')
    a.bring_to_front()
    expect(a.locator('#leadIdentity')).to_contain_text('当前登录 SIM-OPS-01', timeout=5000)
    expect(a.locator('#leadReceipt')).to_contain_text('不能代接')
    st = a_state(a)
    rec('② 回到甲：同步为 SIM-OPS-01（区域销售运营）只读，无接单按钮；任务仍待接；提示来自另一标签页',
        (True, False, '尚未接单 · 当前 SIM-OPS-01（区域销售运营）不能代接', True, []),
        (st['who'].startswith('当前登录 SIM-OPS-01 · 区域销售运营'), st['accept'], st['receipt'], '其他标签页切换为 SIM-OPS-01' in st['notice'], st['acts']))
    shot(a, 'A_synced_to_ops_readonly')

    # ③ 乙页切回消体负责人 → 甲页恢复可接单
    b_login(b, 'SIM-EL-01')
    a.bring_to_front()
    expect(a.locator('#leadIdentity')).to_contain_text('当前登录 SIM-EL-01', timeout=5000)
    expect(a.locator('#acceptLeadTask')).to_be_visible()
    rec('③ 乙切回 SIM-EL-01：甲恢复为消体负责人，可接单，仍未写入', (True, []), (a_state(a)['accept'], a_state(a)['acts']))

    # ④ 写入前再核对：工号在点「接单」前已变（模拟事件未送达），停止写入并按新身份刷新
    a.evaluate("localStorage.setItem('ou_ica_community_session','SIM-OPS-01')")  # 同页写入不触发 storage 事件
    a.locator('#acceptLeadTask').click()
    expect(a.locator('#leadNotice')).to_contain_text('已停止本次接单')
    st = a_state(a)
    rec('④ 点接单时工号已变：停止写入（无活动），按 SIM-OPS-01 只读刷新', ([], False, True), (st['acts'], st['accept'], st['who'].startswith('当前登录 SIM-OPS-01')))
    shot(a, 'A_write_stopped_identity_changed')

    # ⑤ 乙页退出登录 → 甲页要求重新登录，任务收起
    b_login(b, None)
    a.bring_to_front()
    expect(a.locator('#leadLogin')).to_be_visible(timeout=5000)
    st = a_state(a)
    rec('⑤ 乙退出：甲显示登录框、无接单按钮、提示已在其他标签页退出', (True, False, True), (st['login'], st['accept'], '已在其他标签页退出登录' in st['notice']))

    # ⑥ 乙登录消体负责人 → 甲接单 → 写入本人
    b_login(b, 'SIM-EL-01')
    a.bring_to_front()
    expect(a.locator('#acceptLeadTask')).to_be_visible(timeout=5000)
    a.locator('#acceptLeadTask').click()
    expect(a.locator('#leadReceipt')).to_contain_text('已接单 · 本人 SIM-EL-01')
    rec('⑥ 消体负责人本人接单：活动 1 条，负责人＝写入人＝SIM-EL-01', [['SIM-EL-01', 'SIM-EL-01']], a.evaluate(ACTS))
    shot(a, 'A_accepted_by_lead')

    # ⑦ 刷新甲页：任务仍在本人名下
    a.reload(wait_until='domcontentloaded')
    a.locator('#openExperienceLead').click()
    a.locator('#leadTask > summary').click()
    expect(a.locator('#leadReceipt')).to_contain_text('已接单')
    st = a_state(a)
    rec('⑦ 刷新后：当前登录 SIM-EL-01、已接单本人、无接单按钮、活动仍 1 条', (True, '已接单 · 本人 SIM-EL-01 · SIM-L6-WSC', False, 1),
        (st['who'].startswith('当前登录 SIM-EL-01'), st['receipt'], st['accept'], len(st['acts'])))

    # ⑧ 乙再换区域销售运营：甲同步只读，看到同一负责人
    b_login(b, 'SIM-OPS-01')
    a.bring_to_front()
    expect(a.locator('#leadReceipt')).to_contain_text('只读', timeout=5000)
    rec('⑧ 接单后乙换运营：甲显示同一负责人 SIM-EL-01，只读', '已由负责人接单 · SIM-EL-01 · SIM-L6-WSC · 当前 SIM-OPS-01（区域销售运营）只读', a.locator('#leadReceipt').inner_text())
    shot(a, 'A_after_accept_ops_readonly')
    rec('无页面脚本错误', [], errors)
    br.close()

json.dump({'device': DEVICE, 'passed': len(steps), 'screenshots': shots, 'steps': steps}, open(os.path.join(OUT, 'e2e_wsc_two_tabs_result.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({'device': DEVICE, 'passed': len(steps), 'screenshots': shots}, ensure_ascii=False))
