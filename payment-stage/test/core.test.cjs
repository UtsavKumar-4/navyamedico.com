const {test}=require('node:test');
const assert=require('node:assert/strict');
const c=require('../functions/core.cjs');
const id='NM'+'a'.repeat(20);
const p={id:'p1',name:'Test device',pack:'1 unit',mrp:1000,discount:10,stock:20,category:'surgical',rx:false};
const o={id,userId:'test-user',payMethod:'upi',status:'Placed',paymentStatus:'Pending online payment',store:'retail',items:[{productId:'p1',name:p.name,pack:p.pack,price:900,qty:1}],total:900};
const i={gatewayOrderId:'order_abc',amount:90000};
const pay={id:'pay_abc',order_id:'order_abc',amount:90000,currency:'INR',status:'captured',captured:true,method:'upi',amount_refunded:0,refund_status:null};
test('test project guard',()=>{assert(c.isTestProject('demo-navya-payments'));assert(c.isTestProject('navya-medico-payments-test-abc'));assert(!c.isTestProject('navya-medico'));assert(!c.testKey('rzp_live_abc'));assert(c.testKey('rzp_test_abc'));});
test('admin claim and verified email',()=>{const a={admin:true,email_verified:true,email:'navyamedico2020@gmail.com'};assert(c.admin(a));assert(!c.admin({...a,admin:false}));assert(!c.admin({...a,email_verified:false}));assert(!c.admin({...a,email:'other@example.com'}));});
test('webhook authentic raw bytes',()=>{const raw=Buffer.from('{"event":"payment.captured"}');let sig=c.sign(raw,'test-secret');assert(c.validSignature(raw,'test-secret',sig));assert(!c.validSignature(Buffer.concat([raw,Buffer.from(' ')]),'test-secret',sig));assert(!c.validSignature(raw,'wrong',sig));assert(!c.validSignature(raw,'test-secret','x'));});
test('checkout signature binds order and payment',()=>{const sig=c.sign('order_abc|pay_abc','secret');assert(c.validSignature('order_abc|pay_abc','secret',sig));assert(!c.validSignature('order_other|pay_abc','secret',sig));});
test('quote authoritative INR paise',()=>assert.equal(c.quote(o,[p]),90000));
test('reject client total manipulation',()=>assert.throws(()=>c.quote({...o,total:1},[p])));
test('reject price manipulation',()=>assert.throws(()=>c.quote({...o,items:[{...o.items[0],price:1}],total:1},[p])));
test('reject unavailable stock',()=>assert.throws(()=>c.quote(o,[{...p,stock:0}])));
test('reject prescription test order',()=>assert.throws(()=>c.quote(o,[{...p,rx:true,category:'prescription'}])));
test('reject uncertain prescription classification',()=>assert.throws(()=>c.quote(o,[{...p,rx:undefined}])));
test('reject duplicate product',()=>assert.throws(()=>c.quote({...o,items:[o.items[0],o.items[0]],total:1800},[p])));
test('reject ambiguous catalogue',()=>assert.throws(()=>c.quote(o,[p,p])));
test('reject wholesale minimum',()=>assert.throws(()=>c.quote({...o,store:'wholesale'},[p])));
test('reject cancelled or completed order',()=>assert.throws(()=>c.quote({...o,status:'Cancelled'},[p])));
test('captured UPI exact match',()=>assert(c.capturedPayment(pay,i)));
for(const [name,change] of Object.entries({wrongOrder:{order_id:'order_xyz'},wrongAmount:{amount:1},wrongCurrency:{currency:'USD'},authorized:{status:'authorized',captured:false},failed:{status:'failed',captured:false},nonUpi:{method:'card'},refunded:{amount_refunded:90000},partialRefund:{amount_refunded:1},wrongId:{id:'bad'}})){
  test('reject '+name,()=>assert(!c.capturedPayment({...pay,...change},i)));
}
test('never mark as real paid',()=>{const patch=c.verifiedPatch(pay,i,123);assert.equal(patch.paymentStatus,'Test payment verified');assert.equal(patch.paymentMode,'razorpay_test');assert.throws(()=>c.verifiedPatch({...pay,amount:1},i,123));});
