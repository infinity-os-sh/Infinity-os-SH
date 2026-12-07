// Usage: node replay.cjs /path/to/checkout/dist
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(process.argv[2] || './dist', 'ou-community');
const core = require(path.join(root, 'ou-core.js'));
const sandbox = require(path.join(root, 'ou-sandbox-data.js'));
const at = '2026-12-02T12:00:00+08:00';
const actor = 'SIM-FIN-01';
const ctx = sandbox.CTX;

function replay(test) {
  const ledger = core.createLedger(null, {roster: sandbox.ROSTER, clock: () => at});
  function write(line, amount, category, parent, node, hasProof = true) {
    const old = ledger.current('SIM-FIN', line, 'cost');
    const version = old ? old.version + 1 : 1;
    const entry = core.makeEvent({
      sourceSystem: 'SIM-FIN', sourceLine: line, eventType: 'cost', id: line + '-v' + version,
      previousRef: old ? old.id : null, version, observedAt: at, context: {...ctx, node},
      actorPerson: actor, actorRole: '财务',
      payload: {costLine: line, amount, category, allocationRef: parent},
      evidence: hasProof ? [{evidenceId: 'SIM-EV-' + line, sourceSystem: 'SIM-费用原件',
        reference: line, objectId: node, window: ctx.period, asOf: at, ownerRole: '财务',
        access: 'read', version: '1', verifier: actor}] : []
    });
    const outcome = ledger.write({person: actor}, entry);
    assert.ok(outcome.ok, JSON.stringify(outcome));
  }
  for (const [category, amount] of [['brand',80],['trade',60],['shopper',40]]) {
    write('COST-' + category.toUpperCase(), amount, category, null, ctx.node);
  }
  write('SIM-ALLOC-A',20,'trade','COST-TRADE',ctx.node);
  write('SIM-ALLOC-B',15,'trade','COST-TRADE','SIM-TEST-STORE-B');
  if (test.revise) write('SIM-ALLOC-A',test.revisedAmount,'trade','COST-TRADE',ctx.node,false);
  const view = ledger.allocationView('COST-TRADE');
  const actual = {area:ledger.financeInputs(ctx).cost, assigned:view.allocatedSum, pending:view.unallocated};
  return {actual, passed: Object.keys(test.expected).every(k => actual[k] === test.expected[k])};
}

const cases = [
  {name:'两店共享',expected:{area:180,assigned:35,pending:25}},
  {name:'撤回甲店归属依据',revise:true,revisedAmount:20,expected:{area:180,assigned:15,pending:45}},
  {name:'甲店份额未知',revise:true,revisedAmount:null,expected:{area:180,assigned:15,pending:45}}
];
for (const test of cases) {
  const result = replay(test);
  console.log(JSON.stringify({name:test.name, expected:test.expected,...result}));
  if (!result.passed) process.exitCode = 1;
}
