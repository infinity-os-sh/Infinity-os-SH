"""由 v1.2 候选生成 v1.3 候选（消体负责人一场）：只加差量，不改既有约束。
用法：python3 -I make_candidate_v13.py <v1.2 候选 Schema> <输出 JSON>"""
import json, sys, copy
src, out = sys.argv[1], sys.argv[2]
c = copy.deepcopy(json.load(open(src, encoding='utf-8')))
c['title'] = 'ICA 小区投资候选业务合同 v1.3-candidate（基于 v1.2-candidate；消体负责人一场，只加差量）'
S = lambda: {'type': 'string', 'minLength': 1, 'pattern': '\\S'}
NS = lambda: {'type': ['string', 'null']}
DT = lambda: {'type': 'string', 'format': 'date-time'}
NDT = lambda: {'type': ['string', 'null'], 'format': 'date-time'}
c['properties']['eventType']['enum'] += ['activity', 'recall', 'attribution', 'saleApproval', 'onsiteSale']
def branch(t, required, props):
    c['allOf'].append({'if': {'properties': {'eventType': {'const': t}}}, 'then': {'properties': {'payload': {'type': 'object', 'additionalProperties': False, 'required': required, 'properties': props}}}})
# 1 场次：唯一负责人与设计；现场售卖默认关闭（sandboxSaleApprovalRef 可空）
branch('activity', ['activityRef', 'ownerPersonRef', 'theme', 'brandRef', 'sellingPoint', 'placeRef', 'scheduledAt', 'sandboxSaleApprovalRef'], {
    'activityRef': S(), 'ownerPersonRef': S(), 'theme': S(), 'brandRef': S(), 'sellingPoint': S(), 'placeRef': S(), 'scheduledAt': DT(), 'sandboxSaleApprovalRef': NS()})
# 2 记忆反馈：居民本人回答；当场无提示与约定复访分列；两项结果独立
R3 = {'enum': ['recalled', 'notRecalled', 'UNKNOWN']}
branch('recall', ['activityRef', 'respondentRef', 'stage', 'plannedAt', 'actualAt', 'promptMode', 'answeredBy', 'brandAnswer', 'statedBrand', 'pointAnswer', 'statedPoint', 'brandResult', 'pointResult', 'proofRef', 'status'], {
    'activityRef': S(), 'respondentRef': {'type': 'string', 'pattern': '^R-'},
    'stage': {'enum': ['onSiteUnaided', 'followUp']}, 'plannedAt': NDT(), 'actualAt': NDT(),
    'promptMode': {'enum': ['unaided', 'aided', None]}, 'answeredBy': {'const': 'resident'},
    'brandAnswer': {'enum': ['named', 'unnamed', 'cannotRecall', 'refused', 'none']}, 'statedBrand': NS(),
    'pointAnswer': {'enum': ['named', 'cannotRecall', 'refused', 'none']}, 'statedPoint': NS(),
    'brandResult': R3, 'pointResult': R3, 'proofRef': NS(), 'status': {'enum': ['active', 'withdrawn']}})
# 3 活动归属：activityRef × tradeLineKey，可修订
branch('attribution', ['activityRef', 'tradeLineKey', 'proofRef', 'state'], {
    'activityRef': S(), 'tradeLineKey': S(), 'proofRef': S(), 'state': {'enum': ['pending', 'verified', 'withdrawn']}})
# 4 现场售卖模拟授权登记
branch('saleApproval', ['approvalRef', 'activityRef', 'placeRef', 'sku', 'grantedRoles', 'source', 'issuedAt', 'validFrom', 'validTo', 'revoked'], {
    'approvalRef': S(), 'activityRef': S(), 'placeRef': S(), 'sku': S(), 'grantedRoles': {'type': 'array', 'minItems': 1, 'items': S()},
    'source': S(), 'issuedAt': DT(), 'validFrom': DT(), 'validTo': DT(), 'revoked': {'type': 'boolean'}})
# 5 现场售卖（模拟交易）：逐笔引用授权；销售事实仍以 POS 原行为准
branch('onsiteSale', ['activityRef', 'approvalRef', 'tradeLineKey', 'amount', 'placeRef', 'soldAt'], {
    'activityRef': S(), 'approvalRef': NS(), 'tradeLineKey': S(), 'amount': {'type': 'number', 'minimum': 0}, 'placeRef': S(), 'soldAt': DT()})
# 6 既有类型加可选字段：交付关联场次；体验的居民选择计量；渠道可购状态
for b in c['allOf']:
    t = b.get('if', {}).get('properties', {}).get('eventType', {}).get('const')
    if not t: continue
    pp = b['then']['properties']['payload']['properties']
    if t == 'delivery': pp['activityRef'] = NS()
    if t == 'experience':
        pp['visitorCount'] = {'type': ['integer', 'null'], 'minimum': 0}
        pp['sampleQty'] = {'type': ['number', 'null'], 'minimum': 0}
        pp['sampleUnit'] = NS(); pp['memberRef'] = NS()
    if t == 'channel':
        pp['availability'] = {'enum': ['available', 'unavailable', 'unknown']}
        pp['validUntil'] = NDT()
        # e5dc1063（吴所村第 3 版）：线上触点的居民下单路径与小区地址核对（可选）
        pp['purchaseEntry'] = NS(); pp['addressChecked'] = {'type': 'boolean'}
json.dump(c, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', out)
