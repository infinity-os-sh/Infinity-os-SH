const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const dir=__dirname;
function load(prefix){return JSON.parse(fs.readFileSync(path.join(dir,fs.readdirSync(dir).find(n=>n.startsWith(prefix))),'utf8'));}
const rows=load('04_'),schema=load('02_'),results=[];
function check(name,input,expected,actual){assert.deepEqual(actual,expected,name);results.push({name,input,expected,actual});}
function project(records){
 const days={},areas={},sales=new Map(),returns=new Map(),received=new Map(),conflicts=[];
 function diff(key,old,incoming){conflicts.push({key,old,incoming,state:'待核'});}
 for(const r of records){
  const p=r.payload,k=p.tradeLineKey,ref=[r.sourceSystem,r.sourceLine,r.eventType,r.version].join('/');
  if(received.has(ref)){const prev=received.get(ref);if(JSON.stringify(prev)!==JSON.stringify(r))diff(ref,prev.payload.amount,p.amount);continue;}
  received.set(ref,r);
  if(p.kind==='refund'){if(!returns.has(k))returns.set(k,r);else if(returns.get(k).payload.amount!==p.amount)diff(k,returns.get(k).payload.amount,p.amount);continue;}
  if(p.kind==='sale'){if(!sales.has(k))sales.set(k,r);else if(sales.get(k).payload.amount!==p.amount)diff(k,sales.get(k).payload.amount,p.amount);}
 }
 for(const r of received.values()){const p=r.payload;if(p.kind==='fulfil'&&sales.has(p.tradeLineKey)&&sales.get(p.tradeLineKey).payload.amount!==p.amount)diff(p.tradeLineKey,sales.get(p.tradeLineKey).payload.amount,p.amount);}
 function post(day,area,amount){days[day]=(days[day]??0)+amount;areas[area]=(areas[area]??0)+amount;}
 const refunded=new Map();
 for(const r of sales.values())post(r.payload.effectiveDay,r.payload.areaStatus,r.payload.amount);
 for(const r of returns.values()){
  const p=r.payload,orig=sales.get(p.originalLine),sum=(refunded.get(p.originalLine)||0)+p.amount;
  if(!orig||sum>orig.payload.amount){diff(p.originalLine,orig?.payload.amount??null,p.amount);continue;}
  refunded.set(p.originalLine,sum);post(p.effectiveDay,orig.payload.areaStatus,-p.amount);
 }
 return {days,areas,city:Object.values(days).reduce((a,b)=>a+b,0),conflicts};
}
const total=project(rows),want={days:{'2026-12-01':900,'2026-12-02':900},areas:{matched:1200,other:200,pending:400},city:1800,conflicts:[]};
check('P1','04 原始七行',want,total);
check('P2','O2O 成交＋门店履约',700,project(rows.filter(r=>r.payload.saleChannel==='O2O')).city);
check('P3','整批重送',want,project([...rows,...rows]));
const altered=structuredClone(rows.find(r=>r.payload.kind==='fulfil'));altered.sourceLine='SIM-another';altered.payload.amount=710;
const c=project([...rows,altered]);check('P4','同交易行键履约报710', {city:1800,conflicts:[{key:altered.payload.tradeLineKey,old:700,incoming:710,state:'待核'}]}, {city:c.city,conflicts:c.conflicts});
const srcChange=structuredClone(rows[0]);srcChange.payload.amount=610;const sc=project([...rows,srcChange]);check('P5','同来源行报610',[1800,600,610],[sc.city,sc.conflicts[0].old,sc.conflicts[0].incoming]);
const task=rows[0].context.task,target=rows[0].context.target;
const event=(type,payload)=>({...structuredClone(rows[0]),id:'SIM-'+type,eventType:type,payload});
const decision=event('decision',{action:'repeat',state:'approved',reason:'模拟评估',nextReview:null,basisRefs:['SIM-EVID'],authorityRef:'SIM-AUTH',requestedAmount:180});
const exp=event('experience',{taskRef:task,activityRef:'SIM-ACT',consentFollowupRef:null});
const receipt=event('budgetReceipt',{machineRef:'SIM-MACHINE',authorizationRef:'SIM-REL',paymentRef:null,released:180});
const missingAuth=structuredClone(decision),missingBasis=structuredClone(decision);missingAuth.payload.authorityRef=null;missingBasis.payload.basisRefs=[];
const validation=spawnSync('python3',['-c',`import sys,json
from jsonschema import Draft202012Validator,FormatChecker
s,events=json.load(sys.stdin);Draft202012Validator.check_schema(s)
v=Draft202012Validator(s,format_checker=FormatChecker())
print(json.dumps([v.is_valid(e) for e in events]))`],{input:JSON.stringify([schema,[...rows,exp,decision,receipt,missingAuth,missingBasis]]),encoding:'utf8'});
if(validation.status!==0)throw Error(validation.stderr);
const valid=JSON.parse(validation.stdout);assert.deepEqual(valid,[...rows.map(()=>true),true,true,true,false,false]);
const books=[['目标账',target],['事件任务账',task],['证据验收账','SIM-EVID'],['价值预算激励账','SIM-VAL']].map(([book,id])=>({book,id,task,target}));
const links=books.filter(x=>x.task===task&&x.target===target);check('A0','从04首行原任务和目标双键查询',4,links.length);
const login={role:'城市经理',person:'SIM-M',city:'SIM-NJ',scope:'NJ-C01'};
const grant={id:'SIM-AUTH',person:'SIM-M',end:'2026-12-31',cap:200};const at='2026-12-02';
function sign(e,identity,g,struct=true){
 if(!e.context.task||!e.context.target)return '缺原任务或目标';
 if(!struct)return !e.payload.authorityRef?'缺授权引用':'缺签认依据';
 if(identity.role!=='城市经理'||identity.person!==g.person)return '登录岗位无签认权';
 if(identity.city!==e.context.city||identity.scope!==e.context.community)return '责任范围不符';
 if(e.payload.authorityRef!==g.id||at>g.end)return '授权无效或过期';
 if(e.payload.requestedAmount>g.cap)return '超过授权限额';
 if(!e.payload.basisRefs.every(k=>links.some(b=>b.book==='证据验收账'&&b.id===k)))return '依据未核实';
 return '模拟经营签认';
}
for(const [n,e,i,g,struct,why] of [
 ['A1',decision,{...login,role:'美顾'},grant,true,'登录岗位无签认权'],['A2a',decision,login,{...grant,end:'2026-12-01'},true,'授权无效或过期'],['A2b',decision,login,{...grant,cap:100},true,'超过授权限额'],['A3a',missingAuth,login,grant,valid.at(-2),'缺授权引用'],['A3b',missingBasis,login,grant,valid.at(-1),'缺签认依据']]){
 const reason=sign(e,i,g,struct);check(n,{role:i.role,cap:g.cap,end:g.end,auth:e.payload.authorityRef,basis:e.payload.basisRefs},{reason:why,approved:false,released:false},{reason,approved:reason==='模拟经营签认',released:false});
}
function writeReceipt(authenticatedSource){return authenticatedSource==='SIM-BUDGET'?'接收模拟回执':'拒绝：非预算来源';}
check('A4','业务端冒充预算端',{reason:'拒绝：非预算来源',approved:false,released:false},{reason:writeReceipt('ICA'),approved:false,released:writeReceipt('ICA')==='接收模拟回执'});
const legacy={...decision,context:{...decision.context,task:null,target:null}};
check('A5','旧行缺引用可读',{id:legacy.id,missing:['task','target'],sign:'缺原任务或目标'},{id:legacy.id,missing:['task','target'].filter(k=>!legacy.context[k]),sign:sign(legacy,login,grant)});
check('A6','独立 experience 事件，销售投影不含体验',0,project([exp].filter(e=>e.eventType==='pos')).city);
function assess(cost,loss,windows,quality='ok'){
 const missing=[];if(cost===null)missing.push('本档投入核销原件｜财务核验岗');if(loss===null)missing.push('渠道迁移及漏损核对原件｜财务核验岗');
 const values=windows.map((v,i)=>i===1&&quality!=='ok'?null:v);
 if(values.includes(null))missing.push('可比无活动窗口 POS 原件（'+quality+'）｜区域销售运营');
 const gains=values.map(v=>v===null||loss===null||cost===null?null:(total.areas.matched-v-loss)*0.8*0.5-cost);
 const roi=gains.map(g=>g===null||!cost?'UNKNOWN':Math.round(100*g/cost)+'%');
 return {gain:gains,roi,line:loss===null||cost===null?'UNKNOWN':total.areas.matched-loss-cost/0.4,notice:missing.length?'暂缓追加｜'+missing.join('；'):Math.min(...gains)>0?'同规模再试':Math.max(...gains)<0?'停止原配置':'暂缓追加｜跨线或保本',double:values.includes(null)?'待核':missing.length?'待补证':'可比',autoAuthorization:false};
}
const cases=[
 ['F1',180,100,[600,700],'ok',[20,-20],['11%','-11%'],650,'暂缓追加｜跨线或保本','可比'],
 ['F2',null,100,[600,700],'ok',[null,null],['UNKNOWN','UNKNOWN'],'UNKNOWN','暂缓追加｜本档投入核销原件｜财务核验岗','待补证'],
 ['F3',180,null,[600,700],'ok',[null,null],['UNKNOWN','UNKNOWN'],'UNKNOWN','暂缓追加｜渠道迁移及漏损核对原件｜财务核验岗','待补证'],
 ['F4',180,100,[600,null],'原件缺失',[20,null],['11%','UNKNOWN'],650,'暂缓追加｜可比无活动窗口 POS 原件（原件缺失）｜区域销售运营','待核']];
for(const [n,c,l,w,q,gain,roi,line,notice,double] of cases)check(n,{c,l,w,q},{gain,roi,line,notice,double,autoAuthorization:false},assess(c,l,w,q));
for(const q of ['同期促销','期间缺货'])check('F-'+q,{q},'暂缓追加｜可比无活动窗口 POS 原件（'+q+'）｜区域销售运营',assess(180,100,[600,700],q).notice);
for(const [w,expected] of [[[600,620],'同规模再试'],[[700,720],'停止原配置'],[[650,650],'暂缓追加｜跨线或保本']])check('F-'+w.join('/'),w,expected,assess(180,100,w).notice);
check('F-第一组待补',[null,700],[null,-20],assess(180,100,[null,700],'ok').gain);
check('A-正向','候选登录身份及授权在范围内','模拟经营签认',sign(decision,login,grant));
console.log(JSON.stringify({classification:'ASSUMPTION',schemaValid:valid,fourBooks:links,results},null,2));
