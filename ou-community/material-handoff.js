// Candidate: one Wusuocun material line, synthetic plan and finance documents.
// Keep movements and approvals on the original ledger; persist the entire transition once.
(function () {
  'use strict';
  const C = OUSandbox.CTX, scene = OUSandbox.ACTIVITY;
  const key = 'ou_ica_community_v1_1', workflow = 'SIM-WSC-M01-HANDOFF', pending = 'SIM-WSC-MATERIAL-PENDING';
  const base = {context:C, activity:scene.ref, item:'SIM-试吃小瓶', unit:'瓶'};
  const plan = {...base, line:'SIM-L5-M01', qty:3};
  const docs = {
    'SIM-费用原件-内含#1': {treatment:'included',parent:'COST-SHOPPER'},
    'SIM-费用原件-另计#1': {treatment:'extra',parent:null}
  };
  const status = {submitted:'等待区域销售运营核对', returned:'已退回消体负责人', checked:'等待财务核对费用', settled:'费用已确认'};
  function current() {
    const data=JSON.parse(localStorage.getItem(key));
    if (!data || !Array.isArray(data.events)) throw Error('未读到原任务账，请重新打开。');
    return OUCore.createLedger({load:()=>data}, {roster:OUSandbox.ROSTER,brandNames:OUSandbox.BRANDS});
  }
  function needs(ok,msg){if(!ok) throw Error(msg);}
  async function post(identity,action,input,version) {
    function change(){
      const l=current(), s=l.sessionOf(identity), a=l.activityOf(scene.ref), old=l.snapshot(workflow);
      needs(s && a && MaterialTrial.sameContext(a.context,C),'未找到本场本人已接任务。');
      needs((old?.version||0)===version,'记录已变化，请重开核对。');
      let doc=old?.doc, stage;
      if(action==='submit'){
        needs(s.role==='消体负责人' && s.person===a.payload.ownerPersonRef && (!old||old.stage==='returned'),'当前岗位或状态不能提交。');
        needs(input.line.trim(),'请填领退存原单行号。');
        doc={...base,plan,stock:{...base,...input,line:input.line.trim()},proof:null};
        MaterialTrial.inspect(l,C,doc);
        stage='submitted';
      } else if(action==='verify'||action==='return'){
        needs(s.role==='区域销售运营' && s.person!==old?.submitter && old?.stage==='submitted','请由独立运营核对待核记录。');
        if(action==='return') needs(input.reason?.trim(),'请填写退回原因。');
        stage=action==='verify'?'checked':'returned';
      } else {
        needs(action==='finance' && s.role==='财务' && old?.stage==='checked','等待运营核对或财务接手。');
        const receipt=Object.hasOwn(docs,input.ref)?docs[input.ref]:null;
        needs(receipt,'未选可核对的费用凭证，本笔继续待核。');
        // The sample invoice is an independent source, not calculated from the form.
        doc={...doc,proof:{...base,...receipt,line:input.ref,stockLine:'SIM-领退存明细-01',quantity:2,
          amountFen:800,unitFen:400,asOf:'2026-12-07T13:00:00+09:00',payer:'公司',verified:true,verifier:s.person}};
        needs(MaterialTrial.apply(l,C,doc,s.person)!=='PENDING','费用原件与现场单号、实耗或单位未对齐。');
        stage='settled';
      }
      const at=OUCore.nowIso(), history=(old?.history||[]).concat([{stage,by:s.person,at,reason:input.reason||null,
        stock:action==='submit'?doc.stock:null, voucher:doc.proof?.line||null}]);
      l.setSnapshot(workflow,{version:version+1,stage,submitter:action==='submit'?s.person:old.submitter,doc,history});
      l.setSnapshot(pending,stage==='settled'?null:doc);
      localStorage.setItem(key,JSON.stringify(l.state));
    }
    if(navigator.locks) return navigator.locks.request(key,change);
    change();
  }
  function show(host,identity,onDone){
    const l=current(), record=l.snapshot(workflow), a=l.activityOf(scene.ref), role=l.sessionOf(identity)?.role;
    host.replaceChildren();
    if(!a||!['消体负责人','区域销售运营','财务','城市经理'].includes(role)||(!record&&role!=='消体负责人'))return;
    const box=document.createElement('fieldset');host.append(box);
    function add(tag,text,parent=box){const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;}
    add('legend','吴所村 · 试吃物料');
    add('p',record?status[record.stage]:'模拟计划 SIM-L5-M01 · 试吃小瓶 3 瓶');
    const note=add('p','');note.setAttribute('role','status');
    const version=record?.version||0;
    function button(title,action,read){
      const b=add('button',title);b.type='button';b.dataset.material=action;b.className='ou-btn task-btn btn-ghost';
      b.onclick=async()=>{b.disabled=true;try{await post(identity,action,read(),version);onDone();}catch(e){note.textContent=e.message;b.disabled=false;}};
    }
    function field(name,caption,initial='',numeric=false){
      const lab=add('label',caption+' ');lab.style.display='block';
      const i=add('input','',lab);i.name=name;i.value=initial;i.style.maxWidth='100%';if(numeric){i.type='number';i.min=0;i.step=1;}return i;
    }
    if(record){
      const d=record.doc, s=d.stock, used=MaterialTrial.inspect(l,C,d).used;
      add('p',s.line+' · 领用 '+s.issue+'，退回 '+s.returned+'，留存 '+s.balance+'，损耗 '+s.loss+'；实耗 '+used+' 瓶');
      (record.history||[]).forEach(row=>add('div',status[row.stage]+' · '+row.by+(row.reason?' · '+row.reason:'')));
    }
    if(role==='消体负责人' && a.payload.ownerPersonRef===identity.person && (!record||record.stage==='returned')){
      const old=record?.doc.stock||{};
      const line=field('line','领退存原单行号',old.line||'');
      const fields={};Object.entries({issue:'领用（瓶）',returned:'退回（瓶）',balance:'本场结余（瓶）',loss:'损耗（瓶）'}).forEach(([k,title])=>fields[k]=field(k,title,old[k]??'',true));
      button('提交本场实耗','submit',()=>{const input={line:line.value};for(const [k,f] of Object.entries(fields))input[k]=f.value===''?null:f.valueAsNumber;return input;});
    }
    if(role==='区域销售运营'&&record?.stage==='submitted'){
      button('核对同场同物料','verify',()=>({}));const reason=field('reason','退回原因');
      button('退回补正','return',()=>({reason:reason.value}));
    }
    if(role==='财务'&&record?.stage==='checked'){
      const sel=add('select','');sel.name='voucher';
      for(const ref of ['',...Object.keys(docs)]){const o=add('option',ref||'等待费用原件',sel);o.value=ref;}
      add('p','模拟费用原件：领退存明细-01，2 瓶，每瓶 4 元，公司承担 8 元。');
      button('核对原费用凭证','finance',()=>({ref:sel.value}));
    }
  }
  window.WscMaterialHandoff={show,post};
})();
