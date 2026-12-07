"""由 v1.3 候选生成 v1.4 候选（吴所村 v0.2 区域投入：费用归属份额）：只加差量，不改既有约束。
依据：ICA_吴所村区域投入_ClaudeCode任务书_v0.2（签发 2026-12-07 KST）§2 候选 Schema 差量。
用法：python3 -I make_candidate_v14.py <v1.3 候选 Schema> <输出 JSON>"""
import json, sys, copy
src, out = sys.argv[1], sys.argv[2]
c = copy.deepcopy(json.load(open(src, encoding='utf-8')))
c['title'] = 'ICA 小区投资候选业务合同 v1.4-candidate（基于 v1.3-candidate；吴所村 v0.2 费用归属份额，只加差量）'
for b in c['allOf']:
    t = b.get('if', {}).get('properties', {}).get('eventType', {}).get('const')
    if t != 'cost':
        continue
    pp = b['then']['properties']['payload']['properties']
    # 份额（allocationRef 非空）的用途、付款方、受益对象；原费用行可不填
    pp['purpose'] = {'enum': ['进货', '陈列', '动销', None]}
    pp['payerRef'] = {'enum': ['公司', '零售商', '其他', '待核', None]}
    pp['beneficiaryRef'] = {'type': ['string', 'null']}
json.dump(c, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', out)
