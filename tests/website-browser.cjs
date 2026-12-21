'use strict';
// npm run test:shop. Exercise the actual pages and web SDK with isolated
// accounts. Loopback-only requests and a demo project are mandatory.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require('playwright');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8089');
const projectId='demo-navya-shop';
const app=initializeApp({projectId});
const auth=getAuth(app),db=getFirestore(app);
const sdk=path.dirname(require.resolve('web-firebase/package.json'));
const host='http://127.0.0.1:8197/',gate='wholesale-access.html';
const folder=path.join(__dirname,'..');
const pages=new Map();
for(const name of ['index','admin','login','dashboard','retail','wholesale','wholesale-access']){
  const config=JSON.stringify({projectId,authDomain:'localhost',apiKey:'demo-only',appId:'1:100:web:demo'});
  const body=fs.readFileSync(path.join(folder,name+'.html'),'utf8')
    .replace(/const firebaseConfig\s*=\s*\{[^}]*\};/,'const firebaseConfig='+config+';')
    .replace("firebase.initializeApp(firebaseConfig, 'navya-admin');", "$& adminApp.auth().useEmulator('http://127.0.0.1:9099',{disableWarnings:true}); adminApp.firestore().useEmulator('127.0.0.1',8089);")
    .replace('firebase.initializeApp(firebaseConfig);',"$& firebase.auth().useEmulator('http://127.0.0.1:9099',{disableWarnings:true}); if(firebase.firestore)firebase.firestore().useEmulator('127.0.0.1',8089);");
  assert(body.includes(config)&&body.includes('useEmulator')&&!body.includes('navya-medico.firebaseapp.com'));
  pages.set('/'+name+'.html',body);
}
const password=crypto.randomUUID(),adminEmail='navyamedico2020@gmail.com';
const errors=[];
async function newPage(browser,width=1320){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block'});
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(['http://127.0.0.1:9099','http://127.0.0.1:8089'].includes(url.origin))return route.continue();
    if(url.origin+'/'===host){
      if(pages.has(url.pathname))return route.fulfill({contentType:'text/html; charset=utf-8',body:pages.get(url.pathname)});
      if(['/pharmacy.svg','/shop-access.js','/login.js','/shop-stock.js','/shop-orders.js','/shop-orders.css'].includes(url.pathname))
        return route.fulfill({path:path.join(folder,path.basename(url.pathname))});
    }
    if(url.href==='https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js')
      return route.fulfill({path:require.resolve('qrcodejs/qrcode.min.js'),contentType:'application/javascript',headers:{'access-control-allow-origin':'*'}});
    if(url.origin==='https://www.gstatic.com'&&/^\/firebasejs\/10\.7\.1\/firebase-(app|auth|firestore)-compat\.js$/.test(url.pathname))
      return route.fulfill({path:path.join(sdk,path.basename(url.pathname)),contentType:'application/javascript'});
    return route.abort();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>{errors.push(e.message);console.error('Page error',e.message);});
  page.on('dialog',d=>d.accept());
  return page;
}
async function photo(page,name){
  if(process.env.SHOP_CAPTURE)await page.screenshot({path:path.join(process.env.SHOP_CAPTURE,name+'.png'),fullPage:true});
}
async function textSeen(page,selector,text){
  await page.locator(selector).filter({hasText:text}).first().waitFor({state:'visible'});
}
async function inventory(){
  return Promise.all(['catalog','wholesale_catalog'].map(async key=>(await db.doc('navya_medico/'+key).get()).data()?.value[0]));
}
async function stockIs(units){
  for(let i=0;i<60;i++){
    if((await inventory()).every(p=>p?.stock===units))return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.fail('Shared stock did not reach '+units);
}
async function enter(page,selector,value){await page.locator('#'+selector).fill(value);}
async function signIn(page,email){
  await page.click('#signInTab');
  await enter(page,'dealerEmail',email);
  await enter(page,'dealerPassword',password);
  await page.click('#dealerSubmit');
}
async function addRetail(page) {
  for(let i=1;i<10;i++)await page.click('.product-card .qty-inc');
  await page.click('.product-card .add-btn');
  await page.click('#cartFabHeader');
  await textSeen(page,'.cart-total','₹500');
}
async function submitOrder(page, upi=false) {
  await enter(page,'custName','Sample customer');
  await enter(page,'custPhone','9000000002');
  await enter(page,'custAddress','Pickup');
  if(upi){
    await page.check('#payOnlineOption:not(.disabled) input');
    assert(await page.isVisible('#upiPayBlock'));
    assert.equal(await page.locator('a[href^="upi:"],[data-show-qr]').count(),0);
  }
  await page.click('#placeOrderBtn');
  await page.waitForSelector('#ocActions [data-cancel-order]');
  const id=await page.textContent('#ocOrderId');
  assert.match(id,/^NM\w{20}$/);
  return id;
}
async function screen(page, name) {
  if(process.env.SHOP_CAPTURE) await page.screenshot({path:path.join(process.env.SHOP_CAPTURE,name+'.png')});
}
const rowFor=id=>'#ordersTableBody [data-order-id="'+id+'"]';
async function customerOrders(admin,retail,buyer,buyerEmail,previousId) {
  await signIn(buyer,buyerEmail);
  await buyer.waitForSelector('.product-card[data-price="10"]');
  await buyer.goto(host+'dashboard.html');
  await buyer.click('a[href="wholesale-access.html#orders"]');
  await buyer.waitForURL(host+'wholesale.html#orders');
  await textSeen(buyer,'#myOrdersList',previousId);
  await buyer.click('#accountCloseBtn');
  await buyer.locator('.bulk-count').fill('200');
  await buyer.click('.product-card .add-btn');
  await buyer.click('#cartFabHeader');
  const wholesaleId=await submitOrder(buyer);
  await buyer.click('#ocTrackBtn');
  await buyer.click('#trackResult [data-cancel-order]');
  await textSeen(buyer,'#trackResult strong','Cancelled');
  await buyer.click('#trackCloseBtn');
  await buyer.click('#loginOpenBtn');
  await textSeen(buyer,'#myOrdersList',wholesaleId);
  assert.equal(await buyer.locator('#myOrdersList article').count(),2);
  assert.equal(await buyer.locator('#myOrdersList [data-cancel-order]').count(),0);
  await buyer.click('#accountCloseBtn');
  await stockIs(300);
  console.log('PASS approved wholesale history via dashboard and owner cancellation from tracking');

  await admin.click('[data-atab="pay"]');
  await enter(admin,'upiIdInput','demo@upi');
  await admin.click('#saveUpiBtn');
  await textSeen(admin,'#nmToast','UPI ID saved');
  await admin.click('[data-atab="orders"]');
  await addRetail(retail);
  const cancelled=await submitOrder(retail);
  assert(await retail.isHidden('#cartItems'));
  await screen(retail,'Order-receipt');
  await retail.click('#ocActions [data-cancel-order]');
  await textSeen(retail,'#ocActions strong','Cancelled');
  assert(await retail.isHidden('#ocTick'));
  await textSeen(retail,'#ocTitle','Order cancelled');
  await textSeen(admin,rowFor(cancelled),'Cancelled by customer');
  const doc=async id=>(await db.doc('orders/'+id).get()).data();
  const record=await doc(cancelled);
  assert.equal(record.cancelledBy,'customer');
  assert(record.cancelledAt.toMillis()>0);
  assert.equal(record.stockApplied,undefined);
  assert.equal(await admin.locator(rowFor(cancelled)+' [data-confirm-payment]').count(),0);
  await retail.click('#cartClose');
  await retail.goto(host+'dashboard.html');
  await retail.click('a[href="retail.html#orders"]');
  await textSeen(retail,'#myOrdersList',cancelled);
  assert(!((await retail.textContent('#myOrdersList')).includes(wholesaleId)));
  assert.equal(await retail.locator('#myOrdersList article').count(),1);
  await retail.click('#accountCloseBtn');
  await stockIs(300);
  console.log('PASS mobile receipt cancellation, customer-only history and no stock deduction');

  await addRetail(retail);
  const pending=await submitOrder(retail,true);
  await retail.click('#cartClose');
  await retail.click('#loginOpenBtn');
  await retail.click('#myOrdersList [data-cancel-order="'+pending+'"]');
  await textSeen(admin,rowFor(pending),'Cancelled by customer');
  assert.equal(await admin.locator(rowFor(pending)+' [data-confirm-payment]').count(),0);
  await textSeen(retail,'#myOrdersList','Refunds are handled manually');
  await retail.click('#accountCloseBtn');
  console.log('PASS customer can cancel pending UPI in history, cancelled order cannot be marked paid');

  await addRetail(retail);
  const upi=await submitOrder(retail,true), row=rowFor(upi);
  await textSeen(retail,'#ocActions','Awaiting confirmation');
  await inspectQR(retail,upi,'500.00');
  await admin.waitForSelector(row+' [data-confirm-payment]:enabled');
  assert.equal(await admin.locator(row+' option[value="Confirmed"]').count(),0);
  await admin.locator(row+' [data-confirm-payment]').scrollIntoViewIfNeeded();
  await screen(admin,'Manual-UPI');
  await admin.click(row+' .credit-time summary');
  const bankTime=new Date(Date.now()+19800000).toISOString().slice(0,16);
  await admin.fill(row+' [data-credit-time]',bankTime);
  await admin.click(row+' [data-confirm-payment]');
  await textSeen(admin,row+' .order-payment-cell','Payment confirmed');
  await textSeen(retail,'#ocActions','Payment confirmed');
  assert.equal(await admin.locator(row+' [data-confirm-payment]').count(),0);
  assert.equal(await retail.locator('#ocActions [data-cancel-order]').count(),0);
  await retail.waitForSelector('#ocActions a[href^="tel:"]');
  const payment=await doc(upi);
  assert.equal(payment.paymentStatus,'Paid');
  assert.equal(payment.status,'Placed');
  assert.equal(payment.stockApplied,undefined);
  assert(payment.paymentConfirmedAt.toMillis()>0);
  assert.equal(payment.paymentReceivedAt.toMillis(),Date.parse(bankTime+'+05:30'));
  assert.equal(await retail.locator('#ocActions [data-show-qr]').count(),0);
  await admin.click('[data-atab="pay"]');
  await textSeen(admin,'#paymentsBody',upi);
  assert.equal(await admin.locator('#paymentsBody tr').count(),1);
  await textSeen(admin,'#paymentsBody','₹500.00');
  await textSeen(admin,'#paidTotal','₹500.00');
  assert(!(await admin.textContent('#paymentsBody')).includes('Time unavailable'));
  await screen(admin,'UPI-history');
  await mobileReport(admin,'#payTab','Mobile-payments');
  await admin.click('[data-atab="orders"]');
  console.log('PASS confirmed-only ledger with receipt date and amount');
  await stockIs(300);
  await retail.click('#cartClose');
  await retail.click('#loginOpenBtn');
  await textSeen(retail,'#myOrdersList','Payment confirmed');
  assert.equal(await retail.locator('#myOrdersList article').count(),3);
  assert.equal(await retail.locator('#myOrdersList .order-number').first().textContent(),upi);
  assert(await retail.locator('#myOrdersList').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await retail.waitForSelector('#nmToast.show',{state:'hidden'});
  await screen(retail,'Retail-history');
  const transition=async(id,status)=>admin.selectOption(rowFor(id)+' .order-status-select',{label:status});
  await transition(upi,'Confirmed');
  await stockIs(290);
  await textSeen(retail,'#myOrdersList article:first-child strong','Confirmed');
  await transition(upi,'Cancelled');
  await stockIs(300);
  await textSeen(admin,row+' .refund-note','manual refund');
  await textSeen(retail,'#myOrdersList article:first-child','Refunds are handled manually');
  assert.equal((await doc(upi)).paymentStatus,'Paid');
  await retail.click('#accountCloseBtn');
  assert((await admin.textContent('#paymentsBody')).includes('Review refund'));
  console.log('PASS manual UPI receipt, stock handled separately, manual refund notice on cancellation');

  await addRetail(retail);
  const cod=await submitOrder(retail);
  assert.equal(await retail.locator('#trackOpenBtn,#trackPanel,#ocTrackBtn').count(),0);
  await retail.click('#ocOrdersBtn');
  await retail.waitForSelector('#myOrdersList [data-cancel-order]');
  await transition(cod,'Confirmed');
  await stockIs(290);
  await textSeen(retail,'#myOrdersList article:first-child strong','Confirmed');
  assert.equal(await retail.locator('#myOrdersList article').count(),4);
  await textSeen(retail,'#myOrdersList',cod);
  assert.equal(await retail.locator('#myOrdersList [data-cancel-order]').count(),0);
  await retail.click('#accountCloseBtn');
  console.log('PASS live shop confirmation removes the COD cancellation action from My orders');

  await addRetail(retail);
  await retail.check('#payOnlineOption:not(.disabled) input');
  await admin.click('[data-atab="meds"]');
  const changeStock=async units=>{
    await admin.click('#medTableBody .e-edit');
    await enter(admin,'medStock',String(units));
    await admin.click('#medSaveBtn');
    await stockIs(units);
  };
  await changeStock(0);
  await textSeen(admin,'#medTableBody','Out of stock');
  await textSeen(retail,'.cart-warning','Out of stock');
  assert(await retail.isDisabled('#placeOrderBtn'));
  assert(await retail.isHidden('#upiPayBlock'));
  assert(await retail.isDisabled('#payOnlineOption input'));
  await screen(retail,'Stock-cart');
  for(const p of [retail,buyer]){
    await textSeen(p,'.p-oos','Out of stock');
    assert(await p.isDisabled('.product-card .add-btn'));
  }
  await changeStock(290);
  await retail.waitForSelector('#placeOrderBtn:enabled');
  await buyer.waitForSelector('.product-card .add-btn:enabled');
  assert.equal(await retail.locator('.cart-warning').count(),0);
  await retail.click('#cartClose');
  await retail.goto(host+'dashboard.html');
  await retail.click('a[href="wholesale-access.html#orders"]');
  await textSeen(retail,'#message','declined');
  assert.equal(await retail.locator('#myOrdersList,.product-card').count(),0);
  console.log('PASS zero stock in retail, wholesale, admin and an open cart, followed by restock');
  console.log('PASS dashboard wholesale history link enforces approval for retail users');
}
async function mobileReport(page,section,name){
  await page.setViewportSize({width:375,height:812});
  await page.waitForSelector(section+' table');
  if(section==='#medsTab'){
    await page.click('#statExpiring');
    await page.locator('#medTableBody tr[data-id]').first().waitFor({state:'visible'});
    assert(await page.locator('#medTableBody td[data-label="Expiry"]').evaluate(td=>td.getBoundingClientRect().bottom<=innerHeight));
  }
  assert(await page.locator(section+' table').evaluate(table=>table.scrollWidth<=table.parentElement.clientWidth+1));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await screen(page,name);
  await page.setViewportSize({width:1320,height:880});
}
async function checkFilters(admin,retail,buyer){
  // Keep these two historical orders local to the isolated emulator.
  const old='NM00000000000000000991',finished='NM00000000000000000992';
  for(const [id,status] of [[old,'Placed'],[finished,'Delivered']]){
    await db.doc('orders/'+id).set({id,userId:'archive',store:'retail',total:600,payMethod:'cod',
      status,createdAt:Date.now()-86400000,items:[]});
  }
  await admin.click('[data-atab="orders"]');
  await textSeen(admin,'#ordersTableBody',finished);
  const count=async selector=>Number(await admin.textContent(selector));
  const displayed=async selector=>admin.locator(selector+' tr[data-order-id]').count();
  const all=await displayed('#ordersTableBody');
  await admin.click('#statTodayOrders');
  assert.equal(await displayed('#ordersTableBody'),await count('#statTodayOrders'));
  assert.equal(await admin.locator(rowFor(old)+','+rowFor(finished)).count(),0);
  await admin.click('#statTodaySales');
  assert.equal(await admin.locator(rowFor(old)+','+rowFor(finished)).count(),0);
  assert(await admin.locator('.order-status-select').evaluateAll(rows=>rows.every(row=>row.value!=='Cancelled')));
  const total=await admin.locator('td[data-label="Total"]').evaluateAll(rows=>rows.reduce((n,td)=>n+Number(td.textContent.slice(1)),0));
  assert.equal(await admin.textContent('#statTodaySales'),'₹'+total);
  await admin.click('#statPendingOrders');
  assert.equal(await displayed('#ordersTableBody'),await count('#statPendingOrders'));
  assert.equal(await admin.locator(rowFor(old)).count(),1);
  assert.equal(await admin.locator(rowFor(finished)).count(),0);
  assert(await admin.locator('.order-status-select').evaluateAll(rows=>rows.every(row=>!['Delivered','Cancelled'].includes(row.value))));
  await screen(admin,'Orders-pending');
  await mobileReport(admin,'#ordersTab','Mobile-orders');
  await admin.click('[data-orders-filter="all"]');
  assert.equal(await displayed('#ordersTableBody'),all);
  console.log('PASS today and pending filters handle older orders independently and clear to all');

  await admin.click('[data-atab="meds"]');
  const expiry=new Date(Date.now()+19800000).toISOString().slice(0,7);
  for(const [id,value] of Object.entries({medName:'Sample prescription',medPack:'Strip',medMrp:'600',
    medStock:'4',medCompany:'Example Labs',medBatch:'TEST02',medExpiry:expiry}))await enter(admin,id,value);
  await admin.selectOption('#medCategory','prescription');
  await admin.check('#publishTrade');
  await enter(admin,'tradePrice','500');
  await admin.click('#medSaveBtn');
  await textSeen(admin,'#medTableBody','TEST02');
  await admin.click('[data-atab="pay"]');
  for(const card of ['#statLowStock','#statExpiring']){
    assert.equal(await count(card),1);
    await admin.click(card);
    await textSeen(admin,'#medTableBody','TEST02');
    assert.equal(await admin.locator('#medTableBody tr[data-id]').count(),1);
    assert((await admin.textContent('#medTableBody')).includes(expiry));
    if(card==='#statExpiring')await mobileReport(admin,'#medsTab','Mobile-expiry');
    await admin.click('#statCount');
    assert.equal(await admin.locator('#medTableBody tr[data-id]').count(),2);
  }
  await admin.selectOption('#catalogMode','wholesale_catalog');
  assert(await admin.isHidden('#medRx'));
  assert.equal(await admin.locator('#medTableBody .rx-tag').count(),0);
  await admin.selectOption('#catalogMode','catalog');
  assert.equal(await admin.locator('#medTableBody .rx-tag').count(),1);
  console.log('PASS clickable expiry, low stock and all batches show the right details for each store');

  await retail.goto(host+'retail.html');
  const rx='.product-card[data-category="prescription"]';
  await textSeen(retail,rx,'Rx required');
  await retail.click(rx+' .add-btn');
  await retail.click('#cartFabHeader');
  assert(await retail.isVisible('#retailRx'));
  assert(await retail.isDisabled('#placeOrderBtn'));
  await retail.check('#rxConsent');
  await retail.waitForSelector('#placeOrderBtn:enabled');
  await submitOrder(retail);
  await retail.click('#cartClose');
  await buyer.goto(host+'wholesale.html');
  await buyer.waitForSelector(rx);
  assert.equal(await buyer.locator('.p-rx,#rxConsent').count(),0);
  await buyer.locator(rx+' .bulk-count').fill('4');
  await buyer.click(rx+' .add-btn');
  await buyer.click('#cartFabHeader');
  const id=await submitOrder(buyer,true);
  await inspectQR(buyer,id,'2000.00');
  console.log('PASS retail prescription acknowledgement and approved business order for the same batch');
}
async function inspectQR(page,id,total){
  const href=await page.getAttribute('#ocActions .receipt-upi a','href');
  const payload=new URL(href);
  assert.equal(payload.protocol,'upi:');
  assert.equal(payload.searchParams.get('tn'),id);
  assert.equal(payload.searchParams.get('tr'),id);
  assert.equal(payload.searchParams.get('am'),total);
  assert.equal(payload.searchParams.get('pa'),'demo@upi');
  await page.click('#ocActions [data-show-qr]');
  await page.waitForSelector('.receipt-qr canvas',{state:'attached'});
  const png=await page.locator('.receipt-qr canvas').evaluate(node=>node.toDataURL().split(',')[1]);
  const {data,width,height}=require('pngjs').PNG.sync.read(Buffer.from(png,'base64'));
  assert.equal(require('jsqr')(data,width,height)?.data,href);
  await screen(page,'Payment-QR-'+total);
  console.log('PASS decoded UPI QR matches saved order ID, amount and app link');
}
async function verifyPhone(page, number, tryInvalid=false){
  await page.waitForSelector('#phoneForm');
  await enter(page,'mobile',number);
  await page.check('#smsConsent');
  await page.click('#sendOtp');
  await page.waitForSelector('#otp');
  const response=await fetch('http://127.0.0.1:9099/emulator/v1/projects/'+projectId+'/verificationCodes');
  const code=(await response.json()).verificationCodes.findLast(v=>v.phoneNumber==='+91'+number).code;
  if(tryInvalid){
    await enter(page,'otp',code==='000000'?'111111':'000000');
    await page.click('#verifyOtp');
    await textSeen(page,'#message','six digits');
    assert(await page.isVisible('#otp'));
  }
  await enter(page,'otp',code);
  await page.click('#verifyOtp');
}
async function emailLink(page, email){
  await page.waitForSelector('#checkEmail:enabled');
  const result=await fetch('http://127.0.0.1:9099/emulator/v1/projects/'+projectId+'/oobCodes');
  const link=(await result.json()).oobCodes.findLast(row=>row.email===email&&row.requestType==='VERIFY_EMAIL');
  assert(link,'Expected a verification email in the emulator');
  await page.evaluate(code=>firebase.auth().applyActionCode(code),link.oobCode);
  await page.click('#checkEmail');
}
async function verifyRegistration(browser){
  const page=await newPage(browser,375);
  await page.goto(host+'login.html');
  await page.click('#switchLink');
  const email='new@example.test', phone='9000000004';
  await enter(page,'email',email);
  await enter(page,'password',password);
  await page.click('#submitBtn');
  await textSeen(page,'#message','Verification sent');
  await page.click('#checkEmail');
  await textSeen(page,'#message','still pending');
  await page.goto(host+'retail.html#orders');
  await page.waitForSelector('#checkEmail');
  assert.equal(await page.locator('.product-card').count(),0);
  await emailLink(page,email);
  await page.waitForSelector('#phoneForm');
  const uid=(await auth.getUserByEmail(email)).uid;
  await page.goto(host+'dashboard.html');
  await page.waitForSelector('#phoneForm');
  assert(await page.isHidden('#accountMain'));
  await verifyPhone(page,phone,true);
  await page.waitForSelector('#accountMain');
  assert.equal((await auth.getUserByPhoneNumber('+91'+phone)).uid,uid);
  await page.click('#logoutBtn');
  await page.waitForSelector('#phoneTab:enabled');
  await page.click('#phoneTab');
  await verifyPhone(page,phone);
  await page.waitForSelector('#accountMain');
  await textSeen(page,'#userEmail',email);
  assert.equal(await page.evaluate(()=>firebase.auth().currentUser.uid),uid);
  console.log('PASS registration blocks unverified email, missing phone and bad OTP, phone login retains UID');
  await page.click('#logoutBtn');
  await page.waitForSelector('#phoneTab:enabled');
  await page.click('#phoneTab');
  await verifyPhone(page,'9000000005');
  await textSeen(page,'#title','Add an email');
  const second='phone-first@example.test';
  await enter(page,'email',second);
  await enter(page,'password',password);
  await page.click('#submitBtn');
  await textSeen(page,'#message','Verification sent');
  await emailLink(page,second);
  await textSeen(page,'#userEmail',second);
  const byPhone=await auth.getUserByPhoneNumber('+919000000005');
  assert.equal(byPhone.uid,(await auth.getUserByEmail(second)).uid);
  assert(byPhone.emailVerified);
  console.log('PASS phone-first signup requires email link and keeps the original phone UID');
  await page.click('#logoutBtn');
  await page.waitForSelector('#submitBtn:enabled');
  const legacy='existing@example.test';
  await auth.createUser({uid:'original',email:legacy,emailVerified:true,password});
  await enter(page,'email',legacy); await enter(page,'password',password);
  await page.click('#submitBtn');
  await verifyPhone(page,'9000000006');
  await page.waitForSelector('#accountMain');
  assert.equal((await auth.getUserByPhoneNumber('+919000000006')).uid,'original');
  console.log('PASS existing customer links phone without creating a second account');
  await page.click('#logoutBtn');
  await page.waitForSelector('#submitBtn:enabled');
  const conflict='conflict@example.test';
  await auth.createUser({uid:'separate',email:conflict,emailVerified:true,password});
  await enter(page,'email',conflict);await enter(page,'password',password);await page.click('#submitBtn');
  await verifyPhone(page,phone);
  await page.waitForSelector('#message.error:not(:empty)');
  assert.equal((await auth.getUserByPhoneNumber('+91'+phone)).uid,uid);
  assert.equal((await auth.getUser('separate')).phoneNumber,undefined);
  assert(await page.isVisible('#exitSession'));
  await page.click('#exitSession');
  await page.waitForSelector('#submitBtn:enabled');
  console.log('PASS a number owned by another UID cannot be rebound during registration');
  await page.context().close();
}
async function homePage(browser){
  const home=await newPage(browser);
  await home.goto(host+'index.html');
  await home.waitForSelector('a[href="wholesale-access.html"]');
  await home.locator('.hero img').evaluate(img=>img.decode());
  for(const width of [1320,390,320]){
    await home.setViewportSize({width,height:880});
    assert(await home.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await photo(home,'Home-'+width);
  }
  await home.click('a[href="retail.html#orders"]');
  await home.waitForURL(host+'login.html?next=retail#orders');
  await home.waitForSelector('#submitBtn:enabled');
  await photo(home,'Login-mobile');
  console.log('PASS homepage and sign-in work on desktop and small screens, My orders keeps the requested destination');
  await home.context().close();
}
async function run(){
  const buyerEmail='buyer@example.test',retailEmail='retail@example.test';
  for(const [uid,email] of [['shop',adminEmail],['buyer',buyerEmail],['retail',retailEmail]])
    await auth.createUser({uid,email,emailVerified:true,password,
      ...(uid==='shop'?{}:{phoneNumber:uid==='buyer'?'+919000000000':'+919000000001'})});
  await auth.setCustomUserClaims('shop',{admin:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  const admin=await newPage(browser),buyer=await newPage(browser),retail=await newPage(browser,390);
  try{
    await homePage(browser);
    await verifyRegistration(browser);
    await admin.goto(host+'admin.html');
    await enter(admin,'adminEmail',adminEmail);
    await enter(admin,'passInput',password);
    await admin.click('#loginBtn');
    await admin.waitForSelector('#adminMain');
    for(const [id,value] of Object.entries({medName:'Sample pack',medPack:'Box',medMrp:'50',medStock:'300',medCompany:'Example Labs',medBatch:'TEST01',medExpiry:'2099-01'}))
      await enter(admin,id,value);
    await admin.check('#publishTrade');
    await enter(admin,'tradePrice','10');
    await admin.click('#medSaveBtn');
    await textSeen(admin,'#medTableBody','Sample pack');
    await stockIs(300);
    const [shop,privateRow]=await inventory();
    assert.equal(shop.sellPaise,undefined);assert.equal(shop.linkedRetail,undefined);
    assert.equal(shop.mrp,50);assert.equal(privateRow.sellPaise,1000);
    assert.equal(shop.id,privateRow.id);
    const storefront=await admin.context().newPage();
    await storefront.goto(host+'dashboard.html');
    await storefront.waitForURL(host+'login.html');
    await storefront.close();
    console.log('PASS isolated admin session, two prices, separate records');
    await buyer.goto(host+'wholesale.html');
    await buyer.waitForURL(host+gate);
    await buyer.waitForSelector('#accountOption');
    await buyer.waitForSelector('#guestActions a[href^="https://wa.me/"]');
    await photo(buyer,'Wholesale-Enquiry');
    await signIn(buyer,buyerEmail);
    await buyer.waitForSelector('#requestForm');
    await enter(buyer,'business','Example Pharmacy');
    await enter(buyer,'town','Aurangabad');
    await enter(buyer,'phone','9000000000');
    await buyer.click('#sendRequest');
    await textSeen(buyer,'#message','awaiting shop approval');
    await buyer.goto(host+'wholesale.html');
    await buyer.waitForURL(host+gate);
    await textSeen(buyer,'#message','awaiting shop approval');
    assert.equal(await buyer.locator('.product-card').count(),0);
    console.log('PASS guest enquiry and pending direct-link denial');
    await retail.goto(host+'login.html?next=retail');
    await enter(retail,'email',retailEmail);await enter(retail,'password',password);
    await retail.click('#submitBtn');
    await retail.waitForSelector('.product-card[data-price="50"]');
    if(process.env.SHOP_CAPTURE)await retail.screenshot({path:path.join(process.env.SHOP_CAPTURE,'Shop-Header.png')});
    await enter(retail,'siteSearch','labs');
    await retail.waitForSelector('.product-card:visible');
    await enter(retail,'siteSearch','not-available');
    await retail.waitForSelector('#noMatches');
    await retail.goto(host+'wholesale.html');
    await retail.waitForURL(host+gate);
    await retail.waitForSelector('#requestForm');
    assert(await retail.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await photo(retail,'Wholesale-Mobile');
    console.log('PASS mobile retail login, search and gated enquiry');
    await admin.click('[data-atab="dealers"]');
    await admin.waitForSelector('[data-decision="approved"]:enabled');
    await photo(admin,'Wholesale-Review');
    await admin.click('[data-decision="approved"]');
    await admin.waitForSelector('[data-decision="revoked"]:enabled');
    await buyer.click('#dealerRefresh');
    await buyer.waitForSelector('.product-card[data-price="10"]');
    await enter(buyer,'siteSearch','Sample');
    await buyer.locator('.bulk-count').fill('200');
    await buyer.click('.product-card .add-btn');
    await buyer.click('#cartFabHeader');
    await enter(buyer,'custName','Demo Buyer');
    await enter(buyer,'custPhone','9000000000');
    await enter(buyer,'custAddress','Pickup');
    await buyer.click('#placeOrderBtn');
    await textSeen(buyer,'#ocOrderId',/^NM\w{20}$/);
    const orderId=await buyer.textContent('#ocOrderId');
    const order=(await db.doc('orders/'+orderId).get()).data();
    assert.equal(order.total,2000);assert.equal(order.status,'Placed');assert.equal(order.store,'wholesale');
    await stockIs(300);
    console.log('PASS shop approval and 200-pack order at 10 each');
    await buyer.click('#cartClose');
    await buyer.click('#loginOpenBtn');
    await textSeen(buyer,'#myOrdersList',orderId);
    await admin.click('[data-atab="orders"]');
    await admin.click('#ordersTableBody summary');
    await textSeen(admin,'#ordersTableBody .delivery','Pickup');
    await textSeen(admin,'#ordersTableBody','₹10 each');
    const status=admin.locator('.order-status-select');
    await status.selectOption({label:'Confirmed'});
    await stockIs(100);
    await status.selectOption({label:'Cancelled'});
    await stockIs(300);
    assert.equal((await db.doc('orders/'+orderId).get()).data().stockApplied,false);
    console.log('PASS admin confirmation and cancellation adjust both catalogues');
    const merged=await buyer.context().newPage();
    merged.setDefaultTimeout(8000);
    await merged.goto(host+'retail.html#orders');
    await textSeen(merged,'#myOrdersList',orderId);
    await admin.click('[data-atab="dealers"]');
    await admin.click('[data-decision="revoked"]');
    await textSeen(merged,'#myOrdersList','No orders yet');
    assert.equal(await merged.locator('#myOrdersList article').count(),0);
    await merged.close();
    console.log('PASS private orders appear in approved My orders and disappear on revocation');
    await buyer.waitForURL(host+gate);
    await textSeen(buyer,'#message','inactive');
    await buyer.goto(host+'wholesale.html');
    await buyer.waitForURL(host+gate);
    await textSeen(buyer,'#message','inactive');
    await enter(retail,'business','Sample Retail');
    await enter(retail,'town','Kanti');
    await enter(retail,'phone','9000000001');
    await retail.click('#sendRequest');
    await textSeen(retail,'#message','awaiting shop approval');
    await admin.click('[data-uid="retail"][data-decision="declined"]');
    await textSeen(admin,'#dealerStatus','declined');
    await retail.click('#dealerRefresh');
    await textSeen(retail,'#message','declined');
    await retail.goto(host+'retail.html');
    await retail.waitForSelector('.product-card[data-price="50"]');
    console.log('PASS declined wholesale request keeps retail access');
    await buyer.click('#dealerSignOut');
    await buyer.waitForSelector('#dealerLogin');
    await admin.click('[data-uid="buyer"][data-decision="approved"]');
    await admin.waitForSelector('[data-uid="buyer"][data-decision="revoked"]:enabled');
    await signIn(buyer,buyerEmail);
    await buyer.waitForSelector('.product-card[data-price="10"]');
    await buyer.click('#loginOpenBtn');
    await textSeen(buyer,'#myOrdersList','Cancelled');
    await buyer.click('#logoutBtn');
    await buyer.waitForURL(host+gate);
    await buyer.waitForSelector('#accountOption');
    console.log('PASS approved password login, order history and logout');
    await customerOrders(admin,retail,buyer,buyerEmail,orderId);
    await checkFilters(admin,retail,buyer);
    await admin.click('#adminLogoutBtn');
    await admin.waitForSelector('#loginBox');
    console.log('PASS live revocation, repeat denial and admin sign-out');
    const google=await newPage(browser);
    // Google's external iframe library is not available in offline tests.
    // Relay the local emulator's real popup event to the SDK instead.
    await google.route('http://127.0.0.1:9099/emulator/auth/iframe**',route=>route.fulfill({
      contentType:'text/html',body:'<script>onmessage=e=>{if(e.origin===location.origin&&e.data.eventType==="sendAuthEvent")parent.postMessage(e.data.data,"http://127.0.0.1:8197")}</script>'
    }));
    await google.addInitScript(()=>{
      if(location.origin!=='http://127.0.0.1:8197')return;
      window.gapi={iframes:{Iframe:class {},getContext:()=>({
        open:async({url,where},loaded)=>{
          if(new URL(url).origin!=='http://127.0.0.1:9099')throw Error('Expected local Auth emulator');
          const frame=document.createElement('iframe');
          frame.src=url;frame.hidden=true;
          await new Promise(resolve=>{frame.onload=resolve;where.append(frame);});
          return loaded({
            restyle:async()=>{},ping:async()=>{},
            send:()=>{}, // No external GAPI web storage probe in the emulator.
            register:(_,callback)=>addEventListener('message',e=>{
              if(e.source===frame.contentWindow&&e.origin==='http://127.0.0.1:9099'&&e.data.authEvent)callback(e.data);
            })
          });
        }
      })}};
    });
    await google.goto(host+'login.html');
    const [popup]=await Promise.all([google.waitForEvent('popup'),google.click('#googleBtn')]);
    popup.setDefaultTimeout(8000);
    await popup.click('#add-account-button');
    await popup.fill('#email-input','provider@example.test');
    await popup.fill('#display-name-input','Demo Retail');
    await popup.click('#sign-in');
    await verifyPhone(google,'9000000003',true);
    await google.waitForSelector('#accountMain');
    await textSeen(google,'#userEmail','provider@example.test');
    assert(await google.evaluate(()=>firebase.auth().currentUser.providerData.some(p=>p.providerId==='google.com')));
    await google.goto(host+'retail.html');
    await google.waitForSelector('.product-card[data-price="50"]');
    await google.goto(host+'wholesale.html');
    await google.waitForURL(host+gate);
    await google.waitForSelector('#requestForm');
    console.log('PASS emulated Google popup, retail access and wholesale denial');
    assert.deepEqual(errors,[]);
  }catch(err){
    for(const p of browser.contexts().flatMap(context=>context.pages())){
      const state=await p.evaluate(()=>Array.from(document.querySelectorAll('#adminDataStatus,#loginError,#message,#dealerStatus,.toast')).filter(e=>e.getClientRects().length).map(e=>e.textContent.trim().slice(0,160))).catch(()=>[]);
      console.error(new URL(p.url()).pathname,state);
    }
    throw err;
  }finally{await browser.close();}
}
run().catch(err=>{console.error(err);process.exitCode=1;}).finally(async()=>{await db.terminate();await deleteApp(app);});
