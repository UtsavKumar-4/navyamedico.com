const {test,before,after}=require('node:test');
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,query,where}=require('firebase/firestore');
const projectId='demo-navya-migration';
const email='navyamedico2020@gmail.com';
const eligible={email,email_verified:true,admin:true};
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
  alice=env.authenticatedContext('alice').firestore();
  bob=env.authenticatedContext('bob',{email:'bob@example.com',email_verified:true}).firestore();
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
test('anonymous denied; signed-in catalog/settings get only; unknown paths denied',async()=>{
  await assertFails(getDoc(catalog(anon)));
  await assertFails(getDoc(settings(anon)));
  await assertFails(getDoc(order(anon)));
  await assertSucceeds(getDoc(catalog(alice)));
  await assertSucceeds(getDoc(settings(alice)));
  await assertFails(getDocs(collection(alice,'navya_medico')));
  await assertFails(setDoc(doc(admin,'private','x'),{a:1}));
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
  await assertSucceeds(getDocs(query(collection(alice,'orders'),where('userId','==','alice'))));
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
test('customers cannot overwrite/delete; admin can change status only',async()=>{
  await assertFails(updateDoc(order(alice),{status:'Cancelled'}));
  await assertFails(updateDoc(order(bob),{status:'Confirmed'}));
  await assertFails(deleteDoc(order(alice)));
  await assertFails(updateDoc(order(wrong),{status:'Confirmed'}));
  await assertSucceeds(updateDoc(order(admin),{status:'Confirmed'}));
  await assertSucceeds(updateDoc(order(admin,legacyId),{status:'Packed'}));
  await assertFails(updateDoc(order(admin),{status:'Unknown'}));
  await assertFails(updateDoc(order(admin),{userId:'bob',status:'Delivered'}));
  await assertFails(updateDoc(order(admin),{paymentStatus:'Paid'}));
  await assertFails(deleteDoc(order(admin)));
});

test('wholesale catalogue and order creation require approved verified UID and exact email',async()=>{
 const privateCatalog=db=>doc(db,'navya_medico','wholesale_catalog');
 const approval=db=>doc(db,'wholesale_access','bob');
 const wrongEmail=env.authenticatedContext('bob',{email:'changed@example.com',email_verified:true}).firestore();
 const unverifiedDealer=env.authenticatedContext('bob',{email:'bob@example.com',email_verified:false}).firestore();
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
 await assertSucceeds(deleteDoc(approval(admin)));
 await assertFails(getDoc(privateCatalog(bob)));
 const revokedId='NM72345678901234567890';
 await assertFails(setDoc(order(bob,revokedId),{...bulk('bob'),id:revokedId}));
});
