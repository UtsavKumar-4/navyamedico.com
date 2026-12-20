'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {E,at,id,item,purchaseLine,purchase,payment,event,lot,log,release,sale}=require('./erp-fixture.cjs');
const V=require('../erp/vault.js');
const {build}=require('../erp/build.cjs');
const {orderPDF}=require('../functions/order-pdf.cjs');
const balanced=s=>assert.equal(Object.values(E.balances(s)).reduce((a,b)=>a+b,0),0);
test('100+20 receipt at ₹8 less 5%, cost, duplicate reference and pack protection',()=>{
 const s=E.replay(log);assert.equal(s.lots[lot].onHand,1200);assert.equal(s.lots[lot].value,76000);
 assert.equal(E.balances(s).Payable,-76000);balanced(s);
 assert.throws(()=>E.append(s,event(6,purchase)),/already entered/);
 assert.throws(()=>E.append(s,event(6,{kind:'item',item:{...item,size:12}})),/pack size/);
 assert.throws(()=>E.append(s,event(6,{...purchase,ref:'x',lines:[{...purchaseLine,qty:-1}]})),/positive/);
 assert.equal(s.docs.length,1);
});
test('₹50, ₹10 and ₹9 tiers, automatic 10+2, manual discount, boxes, loose units',()=>{
 const s=E.replay(log);
 const quote=(tier,props={})=>E.line(s,{...sale.lines[0],...props},'sale',tier,at);
 assert.equal(quote('retail').amount,50000);assert.equal(quote('retail').free,0);
 const trade=quote('wholesale',{unit:'box',qty:1});assert.equal(trade.amount,10000);assert.equal(trade.free,2);assert.equal(trade.moved,120);
 assert.equal(quote('special',{discount:1000}).amount,8100);
 assert.equal(quote('retail',{unit:'loose',qty:3}).amount,1500);
 assert.equal(E.replay([...log,event(6,sale)]).lots[lot].onHand,1080);
 assert.throws(()=>E.append(s,event(6,{...sale,party:''})),/ledger/);
 assert.throws(()=>E.append(s,event(6,{...sale,expected:1})),/Total changed/);
 assert.throws(()=>quote('wholesale',{qty:110}),/Insufficient/);
 assert.equal(s.lots[lot].onHand,1200);
});
test('batch-limited scheme, volume discount and non-stacking after end date',()=>{
 const next=event(6,{kind:'item',item:{...item,schemeBatch:'x1',disc:500,volume:1500,threshold:10,until:'2026-12-20'}});
 const s=E.replay([...log,next]);
 const l=E.line(s,sale.lines[0],'sale','wholesale',at);
 assert.equal(l.free,2);assert.equal(l.amount,8500);
 assert.equal(E.line(s,sale.lines[0],'sale','wholesale',at+86400000).free,0);
 const t=E.append(s,event(7,{kind:'item',item:{...next.item,schemeBatch:'Y2'}}));
 assert.equal(E.line(t,sale.lines[0],'sale','wholesale',at).free,0);
});
test('prescription, hold, expiry in IST, MRP and receipt checks',()=>{
 const s=E.replay([...log,event(6,{kind:'item',item:{...item,rx:true}})]);
 assert.throws(()=>E.append(s,event(7,sale)),/Prescription/);
 assert.throws(()=>E.append(s,event(7,{kind:'item',item})),/Prescription/);
 assert.throws(()=>E.append(s,event(7,{...sale,at:Date.parse('2027-06-30T18:30Z')})),/expired/);
 assert.throws(()=>E.append(s,event(7,{...sale,reviewed:true,paid:1})),/Confirm/);
 assert.throws(()=>E.append(s,event(7,{kind:'item',item:{...item,rx:true,retail:5001}})),/rates/);
 const t=E.append(s,event(7,{kind:'party',party:{...s.parties.C,hold:true}}));
 assert.throws(()=>E.append(t,event(8,{...sale,reviewed:true})),/hold/);
 assert.equal(E.append(s,event(7,{...sale,reviewed:true})).docs.length,2);
});
test('cumulative partial returns conserve paise and cost, quarantine cannot be sold',()=>{
 const take=(n,units)=>event(n,{kind:'saleReturn',origin:id(6),index:0,units,reason:'Return'});
 const s=E.replay([...log,event(6,sale),take(7,1),take(8,53),take(9,66)]);
 assert.equal(s.bills[id(6)].due,0);assert.equal(s.lots[lot].onHand,1080);assert.equal(s.lots[lot].scrap,120);
 assert.equal(s.lots[lot].scrapValue+s.lots[lot].value,76000);
 assert.equal(E.balances(s).Sales,0);balanced(s);
 assert.throws(()=>E.append(s,take(10,1)),/exceeds/);
 const t=E.append(s,event(10,{kind:'purchaseReturn',origin:id(5),index:0,units:120,scrap:true,reason:'Return'}));
 assert.equal(t.lots[lot].scrap,0);assert.equal(t.bills[id(5)].due,68400);balanced(t);
});
test('partial settlement, FIFO, customer and supplier advance, paid return',()=>{
 const s=E.replay([...log,event(6,{...sale,paid:2500,confirmed:true}),event(7,sale),
  event(8,{kind:'receipt',party:'C',method:'Bank',paid:20000,confirmed:true,use:0})]);
 assert.equal(E.advance(s,'C'),2500);assert.equal(s.docs[1].due,0);assert.equal(s.docs[2].due,0);
 const paid=event(9,{kind:'saleReturn',origin:id(6),index:0,units:120,reason:'Changed'});
 assert.throws(()=>E.append(s,paid),/cash refund/);
 const t=E.replay([...log,event(6,{...sale,paid:2500,confirmed:true}),event(7,sale),
  event(8,{kind:'receipt',party:'C',method:'Bank',paid:20000,confirmed:true,use:0}),
  {...paid,confirmed:true},event(10,sale),event(11,{kind:'receipt',party:'C',...payment,use:2500}),
  event(12,{kind:'payment',party:'S',...payment,use:0,paid:80000,confirmed:true})]);
 assert.equal(t.bills[id(10)].due,7500);assert.equal(t.bills[id(9)].refund,10000);
 assert.equal(E.advance(t,'C'),0);assert.equal(E.advance(t,'S'),4000);balanced(t);
});
test('cash, bank, expenses, date boundaries and stock quarantine',()=>{
 const s=E.replay([...log,event(6,{kind:'journal',type:'Capital',amount:50000,reason:'Opening'}),
 event(7,{kind:'journal',type:'Cash deposit',amount:10000,reason:'Deposit'}),
 event(8,{kind:'expense',reason:'Stationery',method:'Cash',paid:2500,confirmed:true}),
 event(9,{kind:'scrap',lot,units:8,reason:'Damage'})]);
 assert.equal(E.balances(s).Cash,37500);assert.equal(E.balances(s).Bank,10000);
 assert.deepEqual(E.balances(s,'2026-12-21'),{});assert.equal(s.lots[lot].onHand,1192);balanced(s);
 assert.throws(()=>E.append(s,log[0]),/Repeated/);
});
test('web reserve excludes counter sales, rate guard and recall conserve value',()=>{
 const s=E.replay([...log,release]);assert.equal(s.lots[lot].onHand,1000);
 assert.throws(()=>E.append(s,event(7,{kind:'item',item:{...item,mrp:6000,retail:5500}})),/allocated/);
 const t=E.append(s,event(7,{kind:'recall',lot,packs:20}));
 assert.equal(t.lots[lot].onHand,1200);assert.equal(t.lots[lot].value,76000);balanced(t);
});
test('encrypted practice book refuses wrong passphrase, tampering and short keys',async()=>{
 const password=V.id(),book={id:V.id(),log};
 const keys=await V.derive(password),sealed=await V.seal(keys,book);
 assert.ok(!JSON.stringify(sealed).includes(item.name));
 assert.deepEqual((await V.open(sealed,password)).book,book);
 await assert.rejects(V.open(sealed,V.id()),/damaged/);
 await assert.rejects(V.derive('short'),/12/);
 await assert.rejects(V.open({...sealed,data:(sealed.data[0]==='a'?'b':'a')+sealed.data.slice(1)},password),/damaged/);
});
test('portable HTML is self-contained and offline. A staging build excludes live project',()=>{
 const html=build();
 assert.match(html,/connect-src 'none'/);assert.doesNotMatch(html,/<script src|<link rel|navya-medico\.firebaseapp/);
 assert.equal((html.match(/'sha256-/g)||[]).length,4);
 const key='AIza'+'x'.repeat(35);
 assert.throws(()=>build({project:'navya-medico',key}),/dedicated/);
 assert.match(build({project:'navya-staging',key}),/asia-south1-navya-staging\.cloudfunctions/);
});
test('PDF proof escapes display text and falls back to printable HTML for Unicode',()=>{
 const data={name:'X (example)',items:[],totalPaise:5000,taxPaise:0};
 const bytes=Buffer.from(orderPDF(data,{number:'WEB-1',at}),'base64');
 assert.equal(bytes.subarray(0,8).toString(),'%PDF-1.4');assert.match(bytes.toString(),/X \\\(example\\\)/);
 assert.equal(orderPDF({...data,name:'अनु'},{number:'WEB-1',at}),null);
});
