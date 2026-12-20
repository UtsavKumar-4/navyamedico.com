const {test,before,after}=require('node:test');const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,query,where}=require('firebase/firestore');
let env,anon,retail,dealer,admin,wrong,unverified;
const get=(db,c,id='p1')=>doc(db,c,id);
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-navya-migration',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});anon=env.unauthenticatedContext().firestore();retail=env.authenticatedContext('retail',{email:'retail@example.com',email_verified:true}).firestore();dealer=env.authenticatedContext('dealer',{email:'dealer@example.com',email_verified:true}).firestore();wrong=env.authenticatedContext('dealer',{email:'wrong@example.com',email_verified:true}).firestore();unverified=env.authenticatedContext('dealer',{email:'dealer@example.com',email_verified:false}).firestore();admin=env.authenticatedContext('admin',{email:'navyamedico2020@gmail.com',email_verified:true,admin:true}).firestore();
await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();for(const name of ['inventory_batches','retail_products','wholesale_products','pos_invoices','stock_receipts','order_requests','pos_requests'])await setDoc(get(db,name),{pricePaise:1000,stock:10});await setDoc(get(db,'wholesale_access','dealer'),{email:'dealer@example.com',approved:true});await setDoc(get(db,'orders','retail-order'),{userId:'retail',status:'Placed'});await setDoc(get(db,'orders','dealer-order'),{userId:'dealer',status:'Placed'});});});
after(async()=>{await env?.cleanup();});
test('retail projections signed-in only; wholesale list and get require exact approved verified UID',async()=>{await assertFails(getDoc(get(anon,'retail_products')));await assertSucceeds(getDocs(collection(retail,'retail_products')));for(const db of [anon,retail,wrong,unverified]){await assertFails(getDoc(get(db,'wholesale_products')));await assertFails(getDocs(collection(db,'wholesale_products')));}await assertSucceeds(getDocs(collection(dealer,'wholesale_products')));await assertSucceeds(getDocs(collection(admin,'wholesale_products')));});
test('private inventory, receipts and POS are admin-read only, request ids hidden even from admin',async()=>{for(const name of ['inventory_batches','pos_invoices','stock_receipts']){for(const db of [anon,retail,dealer])await assertFails(getDoc(get(db,name)));await assertSucceeds(getDoc(get(admin,name)));}for(const name of ['order_requests','pos_requests'])await assertFails(getDoc(get(admin,name)));});
test('every client including admin cannot directly mutate shared stock, projections, bills or online orders',async()=>{for(const db of [retail,dealer,admin])for(const name of ['inventory_batches','retail_products','wholesale_products','pos_invoices','stock_receipts','orders']){await assertFails(setDoc(get(db,name,'new'),{stock:5}));await assertFails(updateDoc(get(db,name),{stock:5}));await assertFails(deleteDoc(get(db,name)));}});
test('owned order reads and queries only; no direct status update',async()=>{await assertSucceeds(getDoc(get(retail,'orders','retail-order')));await assertFails(getDoc(get(retail,'orders','dealer-order')));await assertSucceeds(getDocs(query(collection(retail,'orders'),where('userId','==','retail'))));await assertFails(getDocs(collection(retail,'orders')));await assertFails(updateDoc(get(admin,'orders','retail-order'),{status:'Cancelled'}));});
test('approval cannot self-grant; admin may revoke and legacy catalogues are frozen',async()=>{await assertFails(setDoc(get(retail,'wholesale_access','retail'),{email:'retail@example.com',approved:true}));await assertSucceeds(getDoc(get(dealer,'wholesale_access','dealer')));await assertSucceeds(deleteDoc(get(admin,'wholesale_access','dealer')));await assertFails(getDocs(collection(dealer,'wholesale_products')));for(const id of ['catalog','wholesale_catalog']){await assertFails(getDoc(get(retail,'navya_medico',id)));await assertFails(setDoc(get(admin,'navya_medico',id),{value:[],updatedAt:0}));}});
test('transaction service runs against actual demo Firestore and prevents competing oversell',async()=>{
 const {runTransaction}=require('firebase/firestore'),{service}=require('../functions/service.cjs');
 await env.withSecurityRulesDisabled(async ctx=>{
  const native=ctx.firestore();
  const db={collection:c=>({doc:id=>doc(native,c,id)}),runTransaction:fn=>runTransaction(native,tx=>fn({get:async r=>{const s=await tx.get(r);return {exists:s.exists(),data:()=>s.data()};},set:(r,v)=>tx.set(r,v),create:(r,v)=>tx.set(r,v),update:(r,v)=>tx.update(r,v)}))};
  const api=service(db,()=>Date.parse('2026-12-20T05:00:00Z')),actor={uid:'admin',token:{admin:true,email_verified:true,email:'navyamedico2020@gmail.com'}};
  const {id}=await api.receiveStock(actor,{requestId:'emulator-receipt-123456789',sku:'E2E',name:'Test medicine',company:'Test',barcode:'',pack:'Strip',batch:'TEST',expiry:'2027-12',quantity:10,supplier:'Test',purchaseRef:'',category:'otc',hsn:'',gstBps:500,mrpPaise:5000,purchasePaise:800,retailPaise:5000,wholesalePaise:1000,rx:false});
  const base={store:'retail',items:[{productId:id,qty:8,expectedPricePaise:5000}],name:'',phone:'',address:'',payMethod:'cash',paymentReceived:true};
  const results=await Promise.allSettled([api.createPosInvoice(actor,{...base,id:'emulator-sale-1234567890'}),api.createPosInvoice(actor,{...base,id:'emulator-sale-2234567890'})]);
  require('node:assert/strict').equal(results.filter(r=>r.status==='fulfilled').length,1);
  const r=await getDoc(doc(native,'inventory_batches',id)),retail=await getDoc(doc(native,'retail_products',id)),wholesale=await getDoc(doc(native,'wholesale_products',id));
  for(const d of [r,retail,wholesale])require('node:assert/strict').equal(d.data().stock,2);
 });
});

test('online invoice owner only, voided bills and internal journals protected',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(get(db,'online_invoices','active'),{userId:'retail',voided:false});
  await setDoc(get(db,'online_invoices','void'),{userId:'retail',voided:true});
 });
 await assertSucceeds(getDoc(get(retail,'online_invoices','active')));
 await assertSucceeds(getDoc(get(admin,'online_invoices','void')));
 await assertFails(getDoc(get(retail,'online_invoices','void')));
 for(const db of [anon,dealer])await assertFails(getDoc(get(db,'online_invoices','active')));
 for(const db of [admin,retail,dealer]){
  await assertFails(getDocs(collection(db,'online_invoices')));
  await assertFails(updateDoc(get(db,'online_invoices','active'),{voided:true}));
  for(const c of ['erp_private','invoice_sequences']){
   await assertFails(getDoc(get(db,c)));await assertFails(setDoc(get(db,c),{last:2}));
  }
 }
});
test('ERP Admin SDK sync, reservations, billing idempotence, cancellation, no double sale or price leak',async()=>{
 const assert=require('node:assert/strict');
 assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(127\.0\.0\.1|localhost):\d+$/);
 const fromFunctions=require('node:module').createRequire(require.resolve('../functions/index.cjs'));
 const {initializeApp,deleteApp}=fromFunctions('firebase-admin/app');
 const {getFirestore}=fromFunctions('firebase-admin/firestore');
 const {service}=require('../functions/service.cjs');
 const {at,id,admin:actor,user,item,log,lot,release,sync,event,webOrder}=require('./erp-fixture.cjs');
 const app=initializeApp({projectId:'demo-navya-migration'},'erp-firestore-test'),db=getFirestore(app);
 let clock=at;
 const api=service(db,()=>clock),send=v=>api.erpSync(actor,v);
 const read=async (c,k)=>(await db.collection(c).doc(k).get()).data();
 const product='erp_'+lot;
 try{
  for(const a of [null,user,{...actor,token:{...actor.token,admin:false}},{...actor,token:{...actor.token,email_verified:false}}])
    await assert.rejects(api.erpSync(a,{mode:'monitor'}),/admin/);
  assert.equal((await send(sync())).web[lot].stock,20);
  assert.equal((await send(sync())).size,6);
  await assert.rejects(send({...sync(),book:id(5678)}),/another book/);
  await assert.rejects(send(sync([{...log[0],item:{...item,retail:4900}}])),/conflict/);
  const retailRow=await read('retail_products',product);
  assert.equal(retailRow.pricePaise,5000);
  for(const k of ['wholesalePaise','purchasePaise','erpBook','revenue','held','sold'])assert.equal(retailRow[k],undefined);
  assert.equal((await read('wholesale_products',product)).pricePaise,1000);
  await assert.rejects(api.createPosInvoice(actor,{...webOrder,payMethod:'cash',paymentReceived:true}),/counter stock/);
  await assert.rejects(api.updatePrices(actor,{id:product,version:1,retailPaise:3000,mrpPaise:5000,purchasePaise:1000,wholesalePaise:2000}),/laptop/);
  const recall=(count,n=7,prev=release.id)=>({...sync([event(n,{kind:'recall',lot,packs:count})],n-1,prev),mode:'recall'});
  await api.placeOnlineOrder(user,webOrder);
  await assert.rejects(send(recall(11)),/reserved/);
  await assert.rejects(send({...recall(1),mode:'sync'}),/invalid/);
  const once=await send(recall(10)),twice=await send(recall(10));
  for(const response of [once,twice])assert.deepEqual(response.web[lot],{held:10,stock:0,sold:0,revenue:0});
  const status={id:webOrder.id,status:'Confirmed',reviewed:true};
  clock=Date.parse('2027-07-01T00:01Z');
  await assert.rejects(api.changeOrderStatus(actor,status),/expired/);
  assert.equal(await read('online_invoices',webOrder.id),undefined);
  clock=at;
  await Promise.all([api.changeOrderStatus(actor,status),api.changeOrderStatus(actor,status)]);
  const invoice=await read('online_invoices',webOrder.id);
  assert.equal(invoice.number,'WEB-000000001');assert.equal(invoice.voided,false);
  assert.equal(Buffer.from(invoice.pdf,'base64').subarray(0,5).toString(),'%PDF-');
  const report=await send({mode:'monitor'});
  assert.equal(report.events.length,7);
  assert.deepEqual(report.web[lot],{stock:0,held:0,sold:10,revenue:50000});
  assert.equal((await read('orders',webOrder.id)).paymentStatus,'Cash on Delivery');
  await assert.rejects(send(recall(1,8,id(7))),/reserved/);
  for(let i=0;i<2;i++)await api.changeOrderStatus(actor,{...status,status:'Cancelled'});
  assert.equal((await read('online_invoices',webOrder.id)).voided,true);
  assert.deepEqual((await send({mode:'monitor'})).web[lot],{stock:10,held:0,sold:0,revenue:0});
  const second={...webOrder,id:'NM00000000000000000002'};
  const race=await Promise.allSettled([send(recall(10,8,id(7))),api.placeOnlineOrder(user,second)]);
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await read('retail_products',product)).stock,0);
 }finally{await deleteApp(app);}
});
