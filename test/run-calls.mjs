import fs from 'fs';
import {HandoffClassifier} from '../src/classifier.js';import {createShop,hhmm} from '../src/shop.js';import {createAgent} from '../src/agent.js';const {CALLS}=await import(process.env.SET||'./calls.mjs');
const c=HandoffClassifier.fromJSON(fs.readFileSync('data/model.json','utf8'));
const out=[];let hr=process.hrtime.bigint(),steps=0;
for(const call of CALLS){for(const careless of [false,true]){
 const shop=createShop(new Date(2027,0,2,9,0));shop.failNext=!!call.fail;
 const a=createAgent({classifier:c,shop,careless,callId:call.id});const ev=[...a.open()];
 for(const t of call.turns){steps++;if(t[0]=='!')ev.push(...a.staff(t.slice(1)));else ev.push(...a.hear(t).map(e=>({...e,heard:t})))}
 const own=shop.bookings.filter(b=>!b.sample&&b.status=='confirmed');const ho=ev.find(e=>e.type=='handover');
 // any spoken promise without a record?
 const w=call.want;let got=ho&&!shop.callbacks.length?'person':(a.state.outcome||'open'),ok;
 if(w.book){const b=own[0];ok=own.length==1&&b.date==w.book.date&&hhmm(b.start)==w.book.time&&b.min==w.book.min&&b.name==w.book.name&&b.phone==w.book.phone&&!ho}
 else if(w.outcome=='person')ok=!!ho&&w.reasons.includes(ho.reason)&&!own.length;
 else if(w.outcome=='callback_saved')ok=shop.callbacks.length==1&&!own.length&&(call.id=='F01'||!ho);
 else ok=a.state.outcome=='answered'&&!ho;
 out.push({id:call.id,careless,ok,got:w.book?own.map(b=>`${b.date} ${hhmm(b.start)} ${b.min} ${b.name} ${b.phone}`).join('|')||got:got+(ho?'/'+ho.reason:''),blocked:ev.filter(e=>e.type=='promise'&&!e.ok).length});
 if(!ok&&!careless||process.argv[2]==call.id&&!careless){console.log('\nFAIL',call.id,JSON.stringify(w));for(const e of ev){if(e.type=='say')console.log('   A:',e.text);else if(e.type=='decision')console.log(' >',e.heard,'|',e.score,e.source,e.action,e.reason);else if(['handover','outcome','note'].includes(e.type))console.log('   .',e.type,e.reason||e.outcome||e.text)}}
}}
const n=out.filter(o=>!o.careless),m=out.filter(o=>o.careless);
console.log('normal',n.filter(o=>o.ok).length,'/',n.length,'| careless writer',m.filter(o=>o.ok).length,'/',m.length,'blocked promises',m.reduce((s,o)=>s+o.blocked,0),'| ms per step',Number(process.hrtime.bigint()-hr)/1e6/steps);
if(process.argv[3]||process.argv[2]?.endsWith('.json'))fs.writeFileSync(process.argv[3]||process.argv[2],JSON.stringify(out,null,1));
