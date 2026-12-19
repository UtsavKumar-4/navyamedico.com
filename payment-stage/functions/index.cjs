'use strict';
const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const {defineSecret}=require('firebase-functions/params');
const {initializeApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const core=require('./core.cjs');
const app=initializeApp();
const db=getFirestore();
const keyId=defineSecret('RZP_TEST_KEY_ID');
const keySecret=defineSecret('RZP_TEST_KEY_SECRET');
const webhookSecret=defineSecret('RZP_TEST_WEBHOOK_SECRET');
const opts={region:'asia-south1',maxInstances:2,timeoutSeconds:30,secrets:[keyId,keySecret]};
function gate(){
  const project=app.options.projectId || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  if(!core.isTestProject(project) || !core.testKey(keyId.value()) || !keySecret.value())
    throw new HttpsError('failed-precondition','Test project and test credentials required');
}
async function api(path, method='GET', body){
  const r=await fetch('https://api.razorpay.com/v1/'+path,{
    method,headers:{Authorization:'Basic '+Buffer.from(keyId.value()+':'+keySecret.value()).toString('base64'),
      'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});
  if(!r.ok) throw new Error('Gateway request failed');
  return r.json();
}
function requireUser(req){
  gate();
  if(!req.auth) throw new HttpsError('unauthenticated','Sign in first');
  if(!core.orderIdOk(req.data?.orderId)) throw new HttpsError('invalid-argument','Invalid order ID');
  return req.data.orderId;
}
function intentRef(id){return db.collection('testPaymentIntents').doc(id);}
function orderRef(id){return db.collection('orders').doc(id);}
exports.approveTestOrder=onCall(opts,async req=>{
  const id=requireUser(req);
  if(!core.admin(req.auth.token) || req.data?.reviewed!==true) throw new HttpsError('permission-denied','Admin review required');
  const ir=intentRef(id), or=orderRef(id);
  const intent=await db.runTransaction(async t=>{
    const [os,cs,old]=await Promise.all([t.get(or),t.get(db.doc('navya_medico/catalog')),t.get(ir)]);
    if(!os.exists || !cs.exists || old.exists) throw new HttpsError('failed-precondition','Missing order/catalogue or payment already initiated');
    const order=os.data();
    if(order.id!==id) throw new HttpsError('failed-precondition','Order ID mismatch');
    let amount;
    try{amount=core.quote(order,cs.data().value);}catch{throw new HttpsError('failed-precondition','Order, stock, price or product review failed');}
    const value={orderId:id,userId:order.userId,amount,currency:'INR',state:'creating',mode:'test',createdAt:Date.now()};
    t.create(ir,value);
    return value;
  });
  // Never retry a potentially successful remote create blindly. A timeout leaves a
  // locked intent requiring reconciliation in the test dashboard.
  let remote;
  try{remote=await api('orders','POST',{amount:intent.amount,currency:'INR',receipt:id,partial_payment:false});}
  catch{throw new HttpsError('unavailable','Creation uncertain; admin must reconcile in test dashboard');}
  if(!core.gatewayIdOk(remote.id,'order') || remote.amount!==intent.amount || remote.currency!=='INR' || remote.receipt!==id)
    throw new HttpsError('internal','Gateway response mismatch; reconciliation required');
  await db.runTransaction(async t=>{
    const current=await t.get(ir);
    if(current.data()?.state!=='creating') throw new Error('Unexpected intent state');
    t.create(db.collection('testGatewayOrders').doc(remote.id),{orderId:id});
    t.update(ir,{state:'ready',gatewayOrderId:remote.id});
  });
  return {state:'ready'};
});
exports.getTestCheckout=onCall(opts,async req=>{
  const id=requireUser(req);
  const [i,o]=await Promise.all([intentRef(id).get(),orderRef(id).get()]);
  const intent=i.data(), order=o.data();
  if(!intent || !order || intent.userId!==req.auth.uid || order.userId!==req.auth.uid)
    throw new HttpsError('not-found','Order not available');
  if(intent.state!=='ready' || order.status!=='Placed' || order.paymentStatus!=='Pending online payment')
    throw new HttpsError('failed-precondition','Payment not available');
  // Reconcile gateway state on every checkout launch: never deliberately reopen an already-paid order.
  const remote=await api('orders/'+intent.gatewayOrderId);
  if(remote.id!==intent.gatewayOrderId || !['created','attempted'].includes(remote.status) || remote.amount_paid!==0 || remote.amount!==intent.amount || remote.currency!=='INR')
    throw new HttpsError('failed-precondition','Payment pending reconciliation');
  return {key:keyId.value(),order_id:intent.gatewayOrderId,amount:intent.amount,currency:'INR'};
});
async function applyCapture(payment){
  if(!core.gatewayIdOk(payment?.order_id,'order')) throw new Error('Invalid gateway order');
  const mapping=await db.collection('testGatewayOrders').doc(payment.order_id).get();
  if(!mapping.exists) throw new Error('Unknown gateway order');
  const id=mapping.data().orderId;
  if(!core.orderIdOk(id)) throw new Error('Invalid mapping');
  return db.runTransaction(async t=>{
    const ir=intentRef(id), or=orderRef(id), pr=db.collection('testCapturedPayments').doc(payment.id);
    const [is,os,ps]=await Promise.all([t.get(ir),t.get(or),t.get(pr)]);
    const intent=is.data(),order=os.data();
    if(!intent || !order || order.id!==id || order.userId!==intent.userId || !core.capturedPayment(payment,intent))
      throw new Error('Payment mismatch');
    if(ps.exists){
      if(ps.data().orderId!==id || intent.state!=='verified' || order.testPaymentId!==payment.id) throw new Error('Duplicate mismatch');
      return {verified:true};
    }
    if(intent.state!=='ready' || order.status!=='Placed' || order.paymentStatus!=='Pending online payment' ||
       order.total*100!==intent.amount) throw new Error('Order no longer eligible');
    t.create(pr,{orderId:id,amount:intent.amount,mode:'test'});
    t.update(ir,{state:'verified',paymentId:payment.id});
    t.update(or,core.verifiedPatch(payment,intent,Date.now()));
    return {verified:true};
  });
}
exports.verifyTestCheckout=onCall(opts,async req=>{
  const id=requireUser(req);
  const intent=(await intentRef(id).get()).data();
  if(!intent || intent.userId!==req.auth.uid || !core.gatewayIdOk(req.data?.paymentId,'pay') ||
    !core.validSignature(intent.gatewayOrderId+'|'+req.data.paymentId,keySecret.value(),req.data.signature))
    throw new HttpsError('permission-denied','Verification failed');
  const payment=await api('payments/'+req.data.paymentId);
  if(payment.id!==req.data.paymentId || !core.capturedPayment(payment,intent)) return {verified:false};
  return applyCapture(payment);
});
exports.testPaymentWebhook=onRequest({...opts,secrets:[keyId,keySecret,webhookSecret]},async(req,res)=>{
  try{gate();}catch{return res.sendStatus(503);}
  if(req.method!=='POST') return res.sendStatus(405);
  if(!Buffer.isBuffer(req.rawBody) || req.rawBody.length>262144 ||
     !core.validSignature(req.rawBody,webhookSecret.value(),req.get('X-Razorpay-Signature'))) return res.sendStatus(401);
  let event;
  try{event=JSON.parse(req.rawBody);}catch{return res.sendStatus(400);}
  if(event.event!=='payment.captured') return res.sendStatus(204);
  const id=event.payload?.payment?.entity?.id;
  if(!core.gatewayIdOk(id,'pay')) return res.sendStatus(400);
  try{
    // A signed notification is not the sole source of payment truth.
    const payment=await api('payments/'+id);
    if(payment.id!==id || payment.order_id!==event.payload.payment.entity.order_id) return res.sendStatus(400);
    await applyCapture(payment);
    return res.sendStatus(204);
  }catch{return res.sendStatus(503);}
});
