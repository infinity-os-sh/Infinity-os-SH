#!/usr/bin/env bash
# ICA 小区投资 v1.1 · 一键测试（任一步失败即整体失败）
# 需要：Node ≥ 18、python3 + jsonschema；端到端另需 python3 playwright + chromium。
# 用法：bash ou-community/tests/run_all.sh [--e2e 输出目录]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
C="$ROOT/ou-community/contract/v1.1"
echo "== 1/12 交接包 03 原样回放（25 项，对照 05）"
node "$C/03_沙箱回放_v1.1_20261206_1926_KST.cjs" > /tmp/ou_03.json
python3 -I -c "import json,sys;a=json.load(open('/tmp/ou_03.json'))['results'];b=json.load(open(sys.argv[1]))['results'];assert a==b,'03 与 05 不一致';print('  通过',len(a),'项，与 05 一致')" "$C/05_回放实测_v1.1_20261206_1926_KST.json"
echo "== 2/12 本模块复算 05（25 项回归）"
node "$ROOT/ou-community/tests/regression-05.test.cjs" "$C"
echo "== 3/12 核心验收 + Schema v1.1 校验"
node "$ROOT/ou-community/tests/ou-core.test.cjs" "$C/02_Schema_v1.1_20261206_1926_KST.json" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 4/12 同分支补验（决定一致性 + 原任务书五项）"
node "$ROOT/ou-community/tests/ou-core-v11b.test.cjs" "$C/02_Schema_v1.1_20261206_1926_KST.json" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 5/12 门店与人员两项增补（三组验收；v1.2 候选 Schema）"
node "$ROOT/ou-community/tests/ou-core-v12.test.cjs" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 6/12 城市经理建议一致性（两例）"
node "$ROOT/ou-community/tests/ou-core-v13.test.cjs" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 7/12 消体负责人一场（三例；v1.3 候选 Schema）"
node "$ROOT/ou-community/tests/ou-core-v14-el.test.cjs" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 8/12 现场售卖严格事前授权（三点对照）"
node "$ROOT/ou-community/tests/ou-core-v15-sale-prior.test.cjs" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 9/12 吴所村 v0.2 共享费用回归（签发三例 + 逐店明细）"
node "$ROOT/ou-community/tests/ou-core-v16-shared-cost.test.cjs" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 10/12 吴所村 v0.2 本档投入读取视图（180／188 两组；v1.4 候选 Schema）"
node "$ROOT/ou-community/tests/ou-core-v17-investment-view.test.cjs" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print('  通过',d['passed'],'项')"
echo "== 11/12 签发 replay.cjs（续开发包 check/）三例"
node "$ROOT/ou-community/tests/v02_signed_replay.cjs" "$ROOT" | python3 -I -c "import json,sys;r=[json.loads(l) for l in sys.stdin if l.strip()];assert all(x['passed'] for x in r),r;print('  通过',len(r),'例：'+'／'.join(str(x['actual']['area'])+'/'+str(x['actual']['assigned'])+'/'+str(x['actual']['pending']) for x in r))"
if [ "${1:-}" = "--e2e" ]; then
  OUT="${2:-/tmp/ou_e2e}"
  echo "== 12/12 五岗端到端 ＋ 吴所村 v0.2 路上流程 ＋ 跨标签页换岗（设备仿真）→ $OUT"
  python3 -I -m http.server 8765 --directory "$ROOT" >/tmp/ou_http.log 2>&1 & PID=$!
  trap 'kill $PID 2>/dev/null || true' EXIT; sleep 1
  python3 -I "$ROOT/ou-community/tests/e2e_five_roles.py" http://127.0.0.1:8765 "$OUT"
  python3 -I "$ROOT/ou-community/tests/e2e_wsc_v02.py" http://127.0.0.1:8765 "$OUT/wsc_v02"
  python3 -I "$ROOT/ou-community/tests/e2e_wsc_two_tabs.py" http://127.0.0.1:8765 "$OUT/wsc_two_tabs"
else
  echo "== 12/12 端到端：跳过（加 --e2e 运行）"
fi
