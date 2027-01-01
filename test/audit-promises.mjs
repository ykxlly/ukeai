// Independent audit: for every sentence spoken, compare what it says with what the shop really holds at that moment.
import fs from 'fs';
import {HandoffClassifier} from '../src/classifier.js';import {createShop,hhmm} from '../src/shop.js';import {createAgent} from '../src/agent.js';
const c=HandoffClassifier.fromJSON(fs.readFileSync('data/model.json','utf8'));
let said=0,booked=0,cb=0,free=0,bad=[],blocked=0;
for(const f of ['./calls.mjs','./fresh.mjs','./blind30.mjs']){const {CALLS}=await import(f);
for(const call of CALLS)for(const careless of [false,true]){
 const shop=createShop(new Date(2027,0,2,9,0));shop.failNext=!!call.fail;const a=createAgent({classifier:c,shop,careless,callId:call.id});a.open();
 for(const t of call.turns){const before=JSON.parse(JSON.stringify(shop.bookings)).length;const ev=t[0]=='!'?a.staff(t.slice(1)):a.hear(t);
  for(const e of ev){if(e.type=='promise'&&!e.ok)blocked++;if(e.type!='say')continue;said++;const own=shop.bookings.filter(b=>!b.sample&&b.status=='confirmed');
   if(/you're booked|予約が確定しました/i.test(e.text)){booked++;if(!own.length)bad.push([call.id,e.text])}
   if(/will call you|折り返しお電話します/i.test(e.text)){cb++;if(!shop.callbacks.length)bad.push([call.id,e.text])}
   if(/ is free|空いております/.test(e.text)){free++;const w=a.state.want;if(w.start!=null&&shop.check({date:w.date,start:w.start,min:+(w.service||30)}).status!='available'&&!own.length&&!shop.bookings.some(b=>b.status=='waiting_for_staff'))bad.push([call.id,e.text])}
  }}
}}
console.log({sentences_spoken:said,booking_claims:booked,callback_claims:cb,free_claims:free,blocked,without_a_record:bad});
