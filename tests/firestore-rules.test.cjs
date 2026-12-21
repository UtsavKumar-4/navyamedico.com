const {test,before,after}=require('node:test');
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,query,where,serverTimestamp,Timestamp}=require('firebase/firestore');
const projectId='demo-navya-migration';
const email='navyamedico2020@gmail.com';
const customer={email:'alice@example.com',email_verified:true,phone_number:'+919000000011',firebase:{sign_in_provider:'password'}};
const eligible={email,email_verified:true,admin:true,firebase:{sign_in_provider:'password'}};
const orderId='NM12345678901234567890';
const otherId='NM22345678901234567890';
const legacyId='NM12345678';
const retail=(uid='alice',id=orderId,extra={})=>({id,userId:uid,store:'retail',
  items:[{productId:'p1',name:'Sample',pack:'10',price:500,qty:1}],total:500,
  name:'Customer',phone:'9999999999',address:'Pickup',payMethod:'cod',
  paymentStatus:'Cash on Delivery',status:'Placed',createdAt:Date.now(),...extra});
let env,alice,bob,anon,admin,wrong,unverified,noClaim,stringClaim;
const order=(db,id=orderId)=>doc(db,'orders',id);
const catalog=db=>doc(db,'navya_medico','catalog');
const settings=db=>doc(db,'navya_medico','settings');
before(async()=>{
  env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});
  alice=env.authenticatedContext('alice',customer).firestore();
  bob=env.authenticatedContext('bob',{...customer,firebase:{sign_in_provider:'password'},email:'bob@example.com',email_verified:true}).firestore();
  anon=env.unauthenticatedContext().firestore();
  admin=env.authenticatedContext('admin',eligible).firestore();
  wrong=env.authenticatedContext('wrong',{...eligible,email:'other@example.com'}).firestore();
  unverified=env.authenticatedContext('unverified',{...eligible,email_verified:false}).firestore();
  noClaim=env.authenticatedContext('noclaim',{email,email_verified:true}).firestore();
  stringClaim=env.authenticatedContext('stringclaim',{...eligible,admin:'true'}).firestore();
  await env.withSecurityRulesDisabled(async c=>{
    const db=c.firestore();
    await setDoc(order(db),retail());
    await setDoc(order(db,otherId),retail('bob',otherId));
    await setDoc(order(db,legacyId),{id:legacyId,phone:'9999999999',status:'Placed'});
    await setDoc(catalog(db),{value:[],updatedAt:Date.now()});
    await setDoc(doc(db,'wholesale_access','bob'),{email:'bob@example.com',approved:true});
    await setDoc(doc(db,'navya_medico','wholesale_catalog'),{value:[{name:'Private'}],updatedAt:Date.now()});
    await setDoc(settings(db),{value:{upiId:'store@upi'},updatedAt:Date.now()});
  });
});
after(async()=>{if(env)await env.cleanup()});
test('email and linked phone are both required for every customer path, even for an existing owner',async()=>{
  for(const patch of [{phone_number:''},{phone_number:'spoofed'},{email_verified:false},{email:''},{email_verified:'true'}]){
    const actor=env.authenticatedContext('alice',{...customer,...patch}).firestore();
    await assertFails(getDoc(catalog(actor)));
    await assertFails(getDoc(settings(actor)));
    await assertFails(getDoc(order(actor)));
    await assertFails(getDoc(doc(actor,'wholesale_access','alice')));
    await assertFails(getDoc(doc(actor,'wholesale_enquiries','alice')));
    const id='NM90000000000000000091';
    await assertFails(setDoc(order(actor,id),retail('alice',id)));
    await assertFails(updateDoc(order(actor),cancellation()));
  }
  const noPhone=env.authenticatedContext('bob',{email:'bob@example.com',email_verified:true,firebase:{sign_in_provider:'password'}}).firestore();
  await assertFails(getDoc(doc(noPhone,'navya_medico','wholesale_catalog')));
  const otp=env.authenticatedContext('alice',{...customer,firebase:{sign_in_provider:'phone'}}).firestore();
  await assertSucceeds(getDoc(order(otp)));
  await assertFails(getDoc(doc(otp,'navya_medico','wholesale_catalog')));
});
test('anonymous denied; verified catalog/settings get only; unknown paths denied',async()=>{
  await assertFails(getDoc(catalog(anon)));
  await assertFails(getDoc(settings(anon)));
  await assertFails(getDoc(order(anon)));
  await assertSucceeds(getDoc(catalog(alice)));
  await assertSucceeds(getDoc(settings(alice)));
  await assertFails(getDocs(collection(alice,'navya_medico')));
  await assertFails(setDoc(doc(admin,'private','x'),{a:1}));
});
test('customer phone and Google sessions cannot act as the password-authenticated admin',async()=>{
  for(const provider of ['phone','google.com']){
    const account=env.authenticatedContext('admin',{...eligible,phone_number:customer.phone_number,firebase:{sign_in_provider:provider}}).firestore();
    await assertFails(getDocs(collection(account,'orders')));
    await assertFails(setDoc(settings(account),{value:{upiId:'other@upi'},updatedAt:Date.now()}));
  }
});
test('only verified claimed exact email can manage inventory and UPI',async()=>{
  for(const db of [anon,alice,wrong,unverified,noClaim,stringClaim]){
    await assertFails(setDoc(catalog(db),{value:[],updatedAt:Date.now()}));
    await assertFails(setDoc(settings(db),{value:{upiId:'bad@upi'},updatedAt:Date.now()}));
  }
  await assertSucceeds(setDoc(catalog(admin),{value:[{id:'p1'}],updatedAt:Date.now()}));
  await assertSucceeds(setDoc(settings(admin),{value:{upiId:'good@upi'},updatedAt:Date.now()}));
  await assertFails(setDoc(settings(admin),{value:{upiId:123},updatedAt:Date.now()}));
});
test('customer can get/query only own orders; legacy admin only; phone query denied',async()=>{
  await assertSucceeds(getDoc(order(alice)));
  await assertFails(getDoc(order(bob)));
  await assertFails(getDoc(order(alice,legacyId)));
  await assertFails(getDoc(order(wrong,legacyId)));
  await assertSucceeds(getDoc(order(admin,legacyId)));
  await assertFails(getDocs(query(collection(alice,'orders'),where('userId','==','alice'))));
  await assertSucceeds(getDocs(query(collection(alice,'orders'),where('userId','==','alice'),where('store','==','retail'))));
  await assertFails(getDocs(query(collection(alice,'orders'),where('userId','==','bob'))));
  await assertFails(getDocs(query(collection(alice,'orders'),where('phone','==','9999999999'))));
  await assertFails(getDocs(collection(alice,'orders')));
  await assertSucceeds(getDocs(collection(admin,'orders')));
});
test('order creation validates owner, minimum amount, initial status, payment and fields',async()=>{
  const id='NM32345678901234567890';
  await assertFails(setDoc(order(anon,id),retail('alice',id)));
  await assertFails(setDoc(order(alice,id),retail('bob',id)));
  for(const extra of [{status:'Delivered'},{paymentStatus:'Paid'},{total:1},{store:'wholesale'},{items:[]},{items:[{productId:'p1',name:'Sample',pack:'10',price:500,qty:1,extra:true}]},{items:[{productId:'p1',name:'Sample',pack:'10',price:400,qty:1}]},{items:[{productId:'p1',name:'Sample',pack:'10',price:500,qty:0}]},{admin:true},{createdAt:0},{phone:'not-a-phone'},{phone:'123'}]){
    await assertFails(setDoc(order(alice,id),retail('alice',id,extra)));
  }
  await assertSucceeds(setDoc(order(alice,id),retail('alice',id)));
  const bulkId='NM42345678901234567890';
  await assertSucceeds(setDoc(order(bob,bulkId),retail('bob',bulkId,{store:'wholesale',total:2000,items:[{productId:'p1',name:'Sample',pack:'10',price:2000,qty:1}],payMethod:'upi',paymentStatus:'Pending online payment'})));
});
test('five items accepted, more than five and malformed last item rejected',async()=>{
  const bulk='NM52345678901234567890';
  const item={productId:'p1',name:'Sample',pack:'10',price:500,qty:1};
  const items=Array.from({length:5},(_,i)=>({...item,productId:'p'+i}));
  await assertFails(setDoc(order(alice,bulk),retail('alice',bulk,{items:[...items,item],total:3000})));
  await assertFails(setDoc(order(alice,bulk),retail('alice',bulk,{items:[...items.slice(0,4),{...item,qty:0}],total:4500})));
  await assertSucceeds(setDoc(order(alice,bulk),retail('alice',bulk,{items,total:2500})));
});
test('customers cannot rewrite orders and admin must follow stock and status transitions',async()=>{
  await assertFails(updateDoc(order(alice),{status:'Cancelled'}));
  await assertFails(updateDoc(order(bob),{status:'Confirmed'}));
  await assertFails(deleteDoc(order(alice)));
  await assertFails(updateDoc(order(wrong),{status:'Confirmed'}));
  await assertFails(updateDoc(order(admin),{status:'Confirmed'}));
  await assertSucceeds(updateDoc(order(admin),{status:'Confirmed',stockApplied:true}));
  await assertFails(updateDoc(order(admin),{status:'Placed',stockApplied:false}));
  await assertFails(updateDoc(order(admin,legacyId),{status:'Packed'}));
  await assertSucceeds(updateDoc(order(admin,legacyId),{status:'Cancelled'}));
  await assertFails(updateDoc(order(admin),{status:'Unknown'}));
  await assertFails(updateDoc(order(admin),{userId:'bob',status:'Delivered'}));
  await assertFails(updateDoc(order(admin),{paymentStatus:'Paid'}));
  await assertFails(deleteDoc(order(admin)));
});

test('wholesale catalogue and order creation require approved verified UID and exact email',async()=>{
 const privateCatalog=db=>doc(db,'navya_medico','wholesale_catalog');
 const approval=db=>doc(db,'wholesale_access','bob');
 const wrongEmail=env.authenticatedContext('bob',{...customer,firebase:{sign_in_provider:'password'},email:'changed@example.com',email_verified:true}).firestore();
 const unverifiedDealer=env.authenticatedContext('bob',{...customer,firebase:{sign_in_provider:'password'},email:'bob@example.com',email_verified:false}).firestore();
 for(const db of [anon,alice,wrongEmail,unverifiedDealer])await assertFails(getDoc(privateCatalog(db)));
 await assertSucceeds(getDoc(privateCatalog(bob)));await assertSucceeds(getDoc(privateCatalog(admin)));
 await assertFails(getDoc(approval(alice)));await assertSucceeds(getDoc(approval(bob)));
 await assertFails(setDoc(approval(bob),{approved:true,email:'bob@example.com'}));
 await assertFails(setDoc(doc(alice,'wholesale_access','alice'),{approved:true,email:'alice@example.com'}));
 await assertFails(setDoc(privateCatalog(bob),{value:[],updatedAt:Date.now()}));
 const id='NM62345678901234567890';
 const bulk=(uid)=>retail(uid,id,{store:'wholesale',total:2000,items:[{productId:'p1',name:'Sample',pack:'10',price:2000,qty:1}]});
 await assertFails(setDoc(order(alice,id),bulk('alice')));
 await assertFails(setDoc(order(wrongEmail,id),bulk('bob')));
 await assertFails(setDoc(order(unverifiedDealer,id),bulk('bob')));
 await assertSucceeds(setDoc(order(bob,id),bulk('bob')));
 const fiveId='NM82345678901234567890';
 await assertSucceeds(setDoc(order(bob,fiveId),{...bulk('bob'),id:fiveId,items:Array.from({length:5},(_,i)=>({productId:'p'+i,name:'Sample',pack:'10',price:500,qty:1})),total:2500}));
 await assertFails(updateDoc(order(wrongEmail,fiveId),cancellation()));
 await assertSucceeds(updateDoc(order(bob,fiveId),cancellation()));
 await assertSucceeds(deleteDoc(approval(admin)));
 await assertFails(updateDoc(order(bob,id),cancellation()));
 await assertFails(getDoc(privateCatalog(bob)));
 await assertFails(getDoc(order(bob,id)));
 await assertFails(getDocs(query(collection(bob,'orders'),where('userId','==','bob'),where('store','==','wholesale'))));
 const revokedId='NM72345678901234567890';
 await assertFails(setDoc(order(bob,revokedId),{...bulk('bob'),id:revokedId}));
});

test('verified enquiries are private, immutable and grant no access until shop review',async()=>{
 const applicant=env.authenticatedContext('applicant',{...customer,email:'buyer@example.org',email_verified:true,firebase:{sign_in_provider:'password'}}).firestore();
 const ask=db=>doc(db,'wholesale_enquiries','applicant'),access=db=>doc(db,'wholesale_access','applicant');
 const info={email:'buyer@example.org',business:'Example shop',town:'Kanti',phone:'9999999999',createdAt:serverTimestamp()};
 const grant={email:info.email,approved:true,decision:'approved',reviewedAt:serverTimestamp()};
 for(const actor of [anon,alice,unverified])await assertFails(setDoc(ask(actor),info));
 for(const data of [{...info,approved:true},{...info,email:'x@example.org'},{...info,phone:'hi'},{...info,createdAt:0}])await assertFails(setDoc(ask(applicant),data));
 await assertSucceeds(setDoc(ask(applicant),info));
 await assertSucceeds(getDoc(ask(applicant)));await assertSucceeds(getDocs(collection(admin,'wholesale_enquiries')));
 await assertFails(getDoc(ask(alice)));await assertFails(getDocs(collection(applicant,'wholesale_enquiries')));
 await assertFails(setDoc(ask(applicant),info));await assertFails(deleteDoc(ask(applicant)));
 await assertFails(setDoc(access(applicant),grant));
 await assertFails(setDoc(access(admin),{...grant,decision:'revoked'}));
 const rates=db=>doc(db,'navya_medico','wholesale_catalog');
 await assertFails(getDoc(rates(applicant)));await assertSucceeds(setDoc(access(admin),grant));
 await assertSucceeds(getDoc(rates(applicant)));
 const google=env.authenticatedContext('applicant',{...customer,email:info.email,email_verified:true,firebase:{sign_in_provider:'google.com'}}).firestore();
 await assertSucceeds(getDoc(catalog(google)));await assertFails(getDoc(rates(google)));
 const id='NM00000000000000000041';
 await assertSucceeds(setDoc(order(applicant,id),retail('applicant',id,{store:'wholesale',items:[{productId:'p1',name:'Sample',pack:'Strip',qty:200,price:10}],total:2000})));
 await assertSucceeds(getDocs(query(collection(applicant,'orders'),where('userId','==','applicant'),where('store','==','wholesale'))));
 await assertFails(getDoc(order(google,id)));
 await assertSucceeds(setDoc(access(admin),{...grant,decision:'revoked',approved:false}));
 await assertFails(getDoc(rates(applicant)));await assertFails(getDoc(order(applicant,id)));
});
test('retail line limit stays 50 and fractional rupee orders must add up',async()=>{
 const id='NM00000000000000000042',line={productId:'c',name:'Medicines',pack:'Strip',qty:50,price:10.23};
 const request=retail('alice',id,{items:[line],total:511.5});
 await assertFails(setDoc(order(alice,id),{...request,items:[{...line,qty:200}],total:2046}));
 await assertFails(setDoc(order(alice,id),{...request,total:511.52}));
 await assertSucceeds(setDoc(order(alice,id),request));
});

const cancellation = () => ({status:'Cancelled',cancelledBy:'customer',cancelledAt:serverTimestamp()});
const payment = () => ({paymentStatus:'Paid',paymentConfirmedAt:serverTimestamp()});
const confirmOrder = {status:'Confirmed',stockApplied:true};
const upi = {payMethod:'upi',paymentStatus:'Pending online payment'};
async function place(n, extra={}) {
  const id = 'NM'+String(n).padStart(20,'0');
  await assertSucceeds(setDoc(order(alice,id),retail('alice',id,extra)));
  return db=>order(db,id);
}

test('only owner may cancel a placed COD order with immutable details and a server timestamp',async()=>{
  const ref = await place(501);
  await assertFails(updateDoc(ref(anon),cancellation()));
  await assertFails(updateDoc(ref(bob),cancellation()));
  for (const change of [{status:'Confirmed'},{userId:'bob'},{cancelledAt:1},{cancelledBy:'store'},
    {total:400},{paymentStatus:'Paid'},{items:[]},{phone:'8888888888'},{stockApplied:false},{store:'wholesale'}])
    await assertFails(updateDoc(ref(alice),{...cancellation(),...change}));
  await assertSucceeds(updateDoc(ref(alice),cancellation()));
  await assertFails(updateDoc(ref(admin),confirmOrder));
  await assertFails(updateDoc(ref(alice),cancellation()));
  await assertFails(updateDoc(ref(admin),{status:'Placed'}));
  await assertSucceeds(getDoc(ref(alice)));
});

test('customer cancellation closes on confirmation, even from another open tab',async()=>{
  const ref = await place(502);
  await assertSucceeds(updateDoc(ref(admin),confirmOrder));
  for(const next of ['Packed','Out for Delivery','Delivered']) {
    await assertFails(updateDoc(ref(alice),cancellation()));
    await assertSucceeds(updateDoc(ref(admin),{status:next}));
  }
  await assertFails(updateDoc(ref(alice),cancellation()));
  await assertFails(updateDoc(ref(admin),{status:'Cancelled',stockApplied:false}));
});

test('UPI payment is admin-only, timestamped, separate from fulfillment and final',async()=>{
  const ref = await place(503,upi), cod = await place(504);
  await assertFails(updateDoc(cod(admin),payment()));
  for (const actor of [anon,alice,bob,wrong,unverified,noClaim,stringClaim])
    await assertFails(updateDoc(ref(actor),payment()));
  await assertFails(updateDoc(ref(admin),confirmOrder));
  await assertFails(updateDoc(ref(admin),{paymentStatus:'Paid'}));
  for(const change of [{status:'Confirmed'},{stockApplied:true},{total:999},{paymentConfirmedAt:123},{userId:'bob'}])
    await assertFails(updateDoc(ref(admin),{...payment(),...change}));
  await assertSucceeds(updateDoc(ref(admin),payment()));
  await assertFails(updateDoc(ref(admin),payment()));
  await assertFails(updateDoc(ref(admin),upi));
  await assertFails(updateDoc(ref(alice),cancellation()));
  await assertSucceeds(updateDoc(ref(admin),confirmOrder));
  await assertSucceeds(updateDoc(ref(admin),{status:'Cancelled',stockApplied:false}));
  await assertFails(updateDoc(ref(admin),payment()));
});

test('only admin may add statement time at confirmation and it cannot be future, pre-order or edited',async()=>{
  const ref=await place(514,upi);
  const credit=paymentReceivedAt=>({...payment(),paymentReceivedAt});
  for(const bad of [Date.now(),null,Timestamp.fromMillis(Date.now()+3600000),Timestamp.fromMillis(Date.now()-86400000)])
    await assertFails(updateDoc(ref(admin),credit(bad)));
  const stamp=Timestamp.fromMillis(Date.now());
  await assertFails(updateDoc(ref(alice),credit(stamp)));
  await assertSucceeds(updateDoc(ref(admin),credit(stamp)));
  await assertFails(updateDoc(ref(admin),{paymentReceivedAt:serverTimestamp()}));
});
test('UPI cancelled before payment cannot be marked paid or reopened',async()=>{
  const ref = await place(505,upi);
  await assertSucceeds(updateDoc(ref(alice),cancellation()));
  await assertFails(updateDoc(ref(admin),payment()));
  await assertFails(updateDoc(ref(admin),confirmOrder));
  const id='NM00000000000000000506';
  await assertFails(setDoc(order(alice,id),retail('alice',id,{...upi,paymentConfirmedAt:serverTimestamp()})));
});

test('racing cancellation with order confirmation or UPI approval allows only one outcome',async()=>{
  const assert=require('node:assert/strict');
  for(const pay of [true,false]){
    const ref=await place(pay?510:511,pay?upi:{});
    const results=await Promise.allSettled([
      updateDoc(ref(alice),cancellation()),
      updateDoc(ref(admin),pay?payment():confirmOrder)
    ]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.find(r=>r.status==='rejected').reason.code,'permission-denied');
    const saved=(await getDoc(ref(admin))).data();
    if(results[0].status==='fulfilled'){
      assert.equal(saved.status,'Cancelled');
      assert.equal(saved.stockApplied,undefined);
      assert.equal(saved.paymentConfirmedAt,undefined);
    } else {
      assert.equal(saved.cancelledBy,undefined);
      assert.equal(saved.status,pay?'Placed':'Confirmed');
      assert.equal(saved.paymentStatus,pay?'Paid':'Cash on Delivery');
    }
  }
});
