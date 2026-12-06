"""由 Schema v1.1 生成 v1.2 候选 Schema（只加差量，不改 v1.1 既有约束）。
用法：python3 -I make_candidate.py <v1.1 Schema> <输出 JSON>"""
import json, sys, copy
src, out = sys.argv[1], sys.argv[2]
s = json.load(open(src, encoding='utf-8'))
c = copy.deepcopy(s)
c['title'] = 'ICA 小区投资候选业务合同 v1.2-candidate（基于 v1.1 20261206_1926_KST，只加差量）'
# 差量 1：两个新事件类型
c['properties']['eventType']['enum'] += ['storeStep', 'staffing']
# 差量 2：门店链步骤
c['allOf'].append({'if': {'properties': {'eventType': {'const': 'storeStep'}}}, 'then': {'properties': {'payload': {
    'type': 'object', 'additionalProperties': False,
    'required': ['step', 'orderRef', 'quantity', 'unit', 'location', 'sourceRef'],
    'properties': {
        'step': {'enum': ['order', 'arrival', 'inventory', 'shelf', 'replenish']},
        'orderRef': {'type': ['string', 'null']},
        'quantity': {'type': ['number', 'null'], 'minimum': 0},
        'unit': {'type': ['string', 'null']},
        'location': {'enum': ['backroom', 'shelf', 'none', None]},
        'sourceRef': {'type': 'string', 'minLength': 1, 'pattern': '\\S'}}}}}})
# 差量 3：实际用人（班次）
c['allOf'].append({'if': {'properties': {'eventType': {'const': 'staffing'}}}, 'then': {'properties': {'payload': {
    'type': 'object', 'additionalProperties': False,
    'required': ['personRef', 'shiftRef', 'activityRef', 'start', 'end', 'deliveryRef', 'sourceRef'],
    'properties': {
        'personRef': {'type': 'string', 'minLength': 1},
        'shiftRef': {'type': 'string', 'minLength': 1},
        'activityRef': {'type': ['string', 'null']},
        'start': {'type': 'string', 'format': 'date-time'},
        'end': {'type': ['string', 'null'], 'format': 'date-time'},
        'deliveryRef': {'type': ['string', 'null']},
        'sourceRef': {'type': 'string', 'minLength': 1, 'pattern': '\\S'}}}}}})
# 差量 4：cost 增加三个可选字段（人工处理方式、所含费用行、更正原因）
for b in c['allOf']:
    if b.get('if', {}).get('properties', {}).get('eventType', {}).get('const') == 'cost':
        pp = b['then']['properties']['payload']['properties']
        pp['laborTreatment'] = {'enum': ['included', 'separate', 'pending']}
        pp['includedIn'] = {'type': ['string', 'null']}
        pp['revisionReason'] = {'type': ['string', 'null']}
json.dump(c, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', out)
