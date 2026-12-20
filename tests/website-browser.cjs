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
      if(url.pathname==='/shop-stock.js')return route.fulfill({path:path.join(folder,'shop-stock.js')});
    }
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
async function run(){
  const buyerEmail='buyer@example.test',retailEmail='retail@example.test';
  for(const [uid,email] of [['shop',adminEmail],['buyer',buyerEmail],['retail',retailEmail]])
    await auth.createUser({uid,email,emailVerified:true,password});
  await auth.setCustomUserClaims('shop',{admin:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  const admin=await newPage(browser),buyer=await newPage(browser),retail=await newPage(browser,390);
  try{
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
    await admin.click('[data-atab="dealers"]');
    await admin.click('[data-decision="revoked"]');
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
    await google.waitForSelector('#accountMain');
    await textSeen(google,'#userEmail','provider@example.test');
    assert.equal(await google.evaluate(async()=>(await firebase.auth().currentUser.getIdTokenResult()).signInProvider),'google.com');
    await google.goto(host+'retail.html');
    await google.waitForSelector('.product-card[data-price="50"]');
    await google.goto(host+'wholesale.html');
    await google.waitForURL(host+gate);
    await google.waitForSelector('#requestForm');
    console.log('PASS emulated Google popup, retail access and wholesale denial');
    assert.deepEqual(errors,[]);
  }catch(err){
    for(const p of [admin,buyer,retail]){
      const state=await p.evaluate(()=>Array.from(document.querySelectorAll('#adminDataStatus,#loginError,#message,#dealerStatus,.toast')).filter(e=>e.getClientRects().length).map(e=>e.textContent.trim().slice(0,160))).catch(()=>[]);
      console.error(new URL(p.url()).pathname,state);
    }
    throw err;
  }finally{await browser.close();}
}
run().catch(err=>{console.error(err);process.exitCode=1;}).finally(async()=>{await db.terminate();await deleteApp(app);});
