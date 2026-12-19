// Synthetic fixtures only. No production or hosted execution.
const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const crypto=require('node:crypto');
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099' ||
   process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8089') throw Error('Local emulators required');
initializeApp({projectId:'demo-navya-payments'});
const auth=getAuth(),db=getFirestore();
(async()=>{
  const password=()=>crypto.randomBytes(18).toString('base64url');
  const adminPassword=password(), customerPassword=password();
  // Use a clean emulator. Existing accounts cause the seeder to stop.
  const a=await auth.createUser({email:'navyamedico2020@gmail.com',emailVerified:true,password:adminPassword});
  await auth.setCustomUserClaims(a.uid,{admin:true});
  const u=await auth.createUser({email:'test-customer@example.test',emailVerified:true,password:customerPassword});
  const item={id:'sample-device',name:'Fictional test device',pack:'1 unit',mrp:1000,discount:0,stock:10,category:'surgical',rx:false};
  const id='NM'+db.collection('orders').doc().id;
  await db.doc('navya_medico/catalog').set({value:[item],updatedAt:Date.now()});
  await db.doc('orders/'+id).create({id,userId:u.uid,store:'retail',items:[{productId:item.id,name:item.name,pack:item.pack,price:1000,qty:1}],total:1000,name:'Synthetic customer',phone:'0000000000',address:'Test address',payMethod:'upi',paymentStatus:'Pending online payment',status:'Placed',createdAt:Date.now()});
  console.log('LOCAL EMULATOR ONLY — temporary synthetic credentials:',{adminEmail:a.email,adminPassword,customerEmail:u.email,customerPassword,orderId:id});
})().catch(e=>{console.error('Seeder failed: use fresh local emulators.',e.message);process.exitCode=1;});
