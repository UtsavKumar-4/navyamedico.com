// Test-only adapter for the NAVYA MEDICO order/admin UI. Never attach to production Firebase.
(function(){
  'use strict';
  const validProject=p=>p==='demo-navya-payments'||/^navya-medico-payments-test-[a-z0-9-]+$/.test(p||'');
  window.createNavyaTestPaymentAdapter=function(app, functions){
    if(!validProject(app.options.projectId)) throw new Error('Test Firebase project required');
    const call=(name,data)=>functions.httpsCallable(name)(data).then(r=>r.data);
    return Object.freeze({
      approve:(orderId)=>call('approveTestOrder',{orderId,reviewed:true}),
      async checkout(orderId){
        if(typeof window.Razorpay!=='function') throw new Error('Razorpay test checkout SDK is not loaded');
        const options=await call('getTestCheckout',{orderId});
        if(!/^rzp_test_[A-Za-z0-9]+$/.test(options.key)) throw new Error('Test key required');
        return new Promise((resolve,reject)=>{
          const checkout=new window.Razorpay({...options,name:'NAVYA MEDICO — TEST ONLY',
            handler:async result=>{
              try{
                const verified=await call('verifyTestCheckout',{orderId,paymentId:result.razorpay_payment_id,
                  signature:result.razorpay_signature});
                resolve(verified.verified===true?'Test payment verified':'Awaiting test verification');
              }catch{resolve('Awaiting test verification');}
            },modal:{ondismiss:()=>resolve('Checkout closed; check order status')}});
          checkout.on('payment.failed',()=>resolve('Test payment failed; check order status'));
          try{checkout.open();}catch{reject(new Error('Unable to open test checkout'));}
        });
      }
    });
  };
})();
