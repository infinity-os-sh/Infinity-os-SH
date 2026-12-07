"""
生成可直接上传到 main 根目录（GitHub Pages）的两个测试页：把 ou-community/ 的 JS 与 CSS 内嵌进页面。
依赖 main 上已有的 infinity-cloudbase/ 与 inf-xd 页面（未改动）。
用法：python3 -I ou-community/build_standalone.py <仓库根目录> <输出目录>
"""
import sys, pathlib, re, subprocess

root, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
ICA_OUT, MOD_OUT, WSC_OUT = 'ica-v35-ou-v1.1-test.html', 'ou-community-invest-v1.1-test.html', 'ica-v35-wsc-v02-test.html'
commit = subprocess.run(['git', '-C', str(root), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
rd = lambda p: (root / p).read_text(encoding='utf-8')
stamp = f'<!-- ICA 小区投资测试页 · 由 ou-community/build_standalone.py 从功能分支提交 {commit} 生成；模块脚本与样式已内嵌。沙箱 ASSUMPTION。 -->\n'


def inline(html):
    # 页面引用的每个 ou-community/*.css 与 *.js 原位内嵌（引用几个就内嵌几个）
    def css(m):
        n = m.group(1); return f'<style>/* {n}（内嵌） */\n' + rd('ou-community/' + n) + '</style>'
    def js(m):
        n = m.group(1); return f'<script>/* {n}（内嵌） */\n' + rd('ou-community/' + n).replace('</script', '<\\/script') + '\n</script>'
    html = re.sub(r'<link rel="stylesheet" href="ou-community/([\w.-]+\.css)">', css, html)
    html = re.sub(r'<script src="ou-community/([\w.-]+\.js)"></script>', js, html)
    assert not re.search(r'(href|src)="ou-community/', html), '仍有外部引用'
    return html


ica = inline(rd('ica-v35-0601-wired.html'))
# 原 ICA 里的「打开小区投资岗位入口」链接指向测试版入口；ui 脚本里的链接同样改名
ica = ica.replace('href="ou-community-invest.html"', f'href="{MOD_OUT}"')
ica = ica.replace('<title>', '<title>[测试 v1.1] ', 1)
mod = inline(rd('ou-community-invest.html'))
mod = mod.replace('美顾的正常入口是原 ICA「路上 → 原任务」。', f'美顾的正常入口是原 ICA「路上 → 原任务」：<a style="color:#f5a623" href="{ICA_OUT}">{ICA_OUT}</a>')
# 吴所村 v0.2（第 3 版 e5dc1063 入口）：岗位入口链接指向测试版小区投资页
wsc = inline(rd('ica-v35-wsc-sandbox.html'))
wsc = wsc.replace("link.href='ou-community-invest.html'", f"link.href='{MOD_OUT}'").replace('<title>', '<title>[测试 吴所村 v0.2] ', 1)
mod = mod.replace("link.href='ou-community-invest.html'", f"link.href='{MOD_OUT}'")
for name, html in [(ICA_OUT, ica), (MOD_OUT, mod), (WSC_OUT, wsc)]:
    html = html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + stamp, 1)
    (out / name).write_text(html, encoding='utf-8')
    print(name, len(html.encode('utf-8')), 'bytes')
