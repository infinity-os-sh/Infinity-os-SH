// Sandbox adapter for a single voucher line. The inventory and finance documents
// are supplied by the replay, never inferred from consumer sample counts.
(function (root) {
  'use strict';
  const ctxKeys = ['community', 'sku', 'task', 'period', 'target'];
  function sameContext(a,b) { return a && b && ctxKeys.every(k => a[k] === b[k]); }
  function inspect(ledger, ctx, doc) {
    const scene = ledger.activityOf(doc.activity);
    const refs = [doc.plan, doc.stock, doc.proof].filter(Boolean);
    if (!scene || !sameContext(scene.context, ctx) ||
      refs.some(r => !sameContext(r.context,ctx) || r.activity !== doc.activity || r.item !== doc.item)) {
      throw Error('场次、物料或经营对象不一致');
    }
    const plan = doc.plan;
    const stock = doc.stock;
    if (!stock || ![stock.issue,stock.returned,stock.balance,stock.loss].every(n=>Number.isInteger(n)&&n>=0))
      throw Error('数量未核齐');
    const used = stock.issue-stock.returned-stock.balance-stock.loss;
    if (used<0) throw Error('领退存数量不平');
    const proof = doc.proof;
    const paired = Boolean(plan && proof && proof.verified && proof.stockLine===stock.line &&
      proof.unit===stock.unit && plan.unit===stock.unit && proof.quantity===used &&
      Number.isSafeInteger(proof.unitFen) && proof.unitFen>=0 && Number.isSafeInteger(used*proof.unitFen) &&
      proof.amountFen===used*proof.unitFen && proof.payer==='公司' &&
      ['included','extra'].includes(proof.treatment));
    return {used, amount:paired?proof.amountFen/100:null, treatment:paired?proof.treatment:'pending'};
  }
  function apply(ledger,ctx,doc,actor) {
    const result = inspect(ledger,ctx,doc);
    if (result.treatment==='pending') return 'PENDING';
    if (actor!==doc.proof.verifier) throw Error('费用核验人与写入人不符');
    const parent = ledger.current('SIM-FIN','COST-SHOPPER','cost');
    if (!parent || !sameContext(parent.context,ctx) || parent.payload.amount===null) throw Error('原费用未核');
    if (doc.proof.treatment==='included' && (doc.proof.parent!==parent.sourceLine || result.amount>parent.payload.amount)) throw Error('已含依据与原费用不符');
    const id = 'SIM-MAT-'+doc.proof.line;
    const rowLine = result.treatment==='included'?parent.sourceLine:id;
    // Read voucher references across current rows, so an already-included voucher
    // cannot also be appended as a separate expense on reclassification.
    const found=ledger.latest(e=>e.eventType==='cost' && e.evidence.some(v=>v.evidenceId===id));
    if (found.length) {
      const stored=found[0];
      const old=ledger.snapshot(id);
      if(found.length===1 && stored.sourceLine===rowLine && old && JSON.stringify(old)===JSON.stringify(doc)) return 'DUPLICATE';
      throw Error('原凭证已登记，请核对版本和冲销');
    }
    const included=result.treatment==='included';
    const event=OUCore.makeEvent({id:id+'-'+rowLine,sourceSystem:'SIM-FIN',sourceLine:rowLine,eventType:'cost',
      context:ctx,actorRole:'财务',actorPerson:actor,observedAt:doc.proof.asOf,
      version:included?parent.version+1:1,previousRef:included?parent.id:null,
      evidence:(included?parent.evidence:[]).concat([{evidenceId:id,sourceSystem:'SIM-费用原件',reference:doc.proof.line,
        objectId:doc.activity,window:ctx.period,asOf:doc.proof.asOf,ownerRole:'财务',access:'read',version:'1',verifier:actor}]),
      payload:included?parent.payload:{category:'shopper',costLine:rowLine,amount:result.amount,allocationRef:null}});
    const w=ledger.write({person:actor},event,{expectedVersion:included?parent.version:0});
    if(!w.ok) throw Error(w.reason||w.result);
    ledger.setSnapshot(id,doc);
    return w.result;
  }
  root.MaterialTrial={inspect,apply,sameContext};
})(globalThis);
