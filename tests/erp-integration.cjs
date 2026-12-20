'use strict';
// Only runs with a demo project, emulator ports and disposable accounts.
// All requests from the portable staging page are intercepted at the browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const {build}=require('../erp/build.cjs'),vault=require('../erp/vault.js');
const {admin,user,sync,lot,webOrder}=require('./erp-fixture.cjs');
const project='demo-navya-test',key='AIza'+'x'.repeat(35);
let api;
const authURL='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+key;
const func='https://asia-south1-'+project+'.cloudfunctions.net/erpSync';
const identity='https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+key;
const act=(p,k,v)=>p.locator('[data-act="'+k+'"]'+(v===undefined?'':'[data-val="'+v+'"]')).first().click();
const post=(url,body,token)=>fetch(url,{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
async function call(name,token,data){
 const r=await post(api+name,{data},token);
 const value=await r.json();
 if(value.error)throw Error(value.error.message);
 return value.result;
}
async function main(){
 assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8089');
 assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
 const fromFunctions=require('node:module').createRequire(require.resolve('../functions/index.cjs'));
 const {initializeApp,deleteApp}=fromFunctions('firebase-admin/app');
 const {getAuth}=fromFunctions('firebase-admin/auth');
 // Run the deployed onCall wrappers in a loopback HTTP test server. The
 // SDK validates disposable tokens through the Authentication emulator.
 process.env.GCLOUD_PROJECT=project;
 process.env.FIREBASE_CONFIG=JSON.stringify({projectId:project});
 const express=fromFunctions('express'),server=express();
 server.use(express.json());
 for(const [name,handler] of Object.entries(require('../functions/index.cjs')))server.post('/'+name,handler);
 const http=server.listen(0,'127.0.0.1');
 await require('node:events').once(http,'listening');
 api='http://127.0.0.1:'+http.address().port+'/';
 const app=initializeApp({projectId:project},'qa');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'navya-staging-'));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 const password=vault.id(),phrase=vault.id();
 try{
  async function account(who,owner){
   const email=who.token.email;
   await getAuth(app).createUser({uid:who.uid,email,password,emailVerified:true});
   if(owner)await getAuth(app).setCustomUserClaims(who.uid,{admin:true});
   const s=await (await post(authURL,{email,password,returnSecureToken:true})).json();
   if(!s.idToken)throw Error('Could not create disposable account.');
   return s.idToken;
  }
  const staff=await account(admin,true),shopper=await account(user,false);
  await assert.rejects(call('erpSync',shopper,{mode:'monitor'}),/admin/);
  const file=path.join(root,'practice.html'),backup=path.join(root,'book.json');
  fs.writeFileSync(file,build({project,key}));
  const {book,events}=sync();
  for(const e of events){
    e.at=Date.now()-60000;
    if(e.kind==='purchase')e.lines[0].expiry='2090-01';
  }
  const sealed=await vault.seal(await vault.derive(phrase),{v:1,id:book,log:events,ack:0,web:{},asOf:0,pending:null});
  fs.writeFileSync(backup,JSON.stringify(sealed));
  const p=await browser.newPage();p.setDefaultTimeout(12000);
  const errors=[];let dropped=false;
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
    const r=route.request(),url=r.url();
    if(url===pathToFileURL(file).href)return route.continue();
    if(![func,identity].includes(url)){errors.push('unexpected external request');return route.abort();}
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST, OPTIONS','content-type':'application/json'};
    if(r.method()==='OPTIONS')return route.fulfill({headers,status:204});
    const body=r.postDataJSON(),auth=(await r.allHeaders()).authorization?.slice(7);
    const out=await post(url===func?api+'erpSync':authURL,body,auth);
    if(body.data?.mode==='recall'&&!dropped&&out.ok){dropped=true;await out.text();return route.abort();}
    await route.fulfill({status:out.status,headers,body:await out.text()});
  });
  await p.goto(pathToFileURL(file).href);await act(p,'lock');
  await p.locator('details summary').click();
  await p.fill('#password',phrase);await p.setInputFiles('#restoreFile',backup);
  await act(p,'restore');await act(p,'go','backup');await act(p,'login');
  await p.fill('#adminEmail',admin.token.email);await p.fill('#adminPassword',password);await act(p,'connect');
  await p.waitForSelector('[data-act=sync]');
  assert.equal((await call('erpSync',staff,{mode:'monitor'})).web[lot].stock,20);
  await call('placeOnlineOrder',shopper,webOrder);
  await call('changeOrderStatus',staff,{id:webOrder.id,status:'Confirmed',reviewed:true});
  await act(p,'sync');await p.locator('#view').getByText(/Last synced/).waitFor();
  await act(p,'go','web');await p.fill('#packs','3');await act(p,'recall');
  await p.locator('#toast.error').waitFor();
  assert.ok(dropped);
  await act(p,'go','backup');await act(p,'sync');
  await p.locator('.notice').filter({hasNotText:'waiting for reconnection'}).waitFor();
  await act(p,'go','web');assert.match(await p.innerText('#view'),/103 Strips/);
  const r=await call('erpSync',staff,{mode:'monitor'});
  assert.deepEqual(r.web[lot],{stock:7,held:0,sold:10,revenue:50000});
  assert.equal(r.size,7);
  assert.deepEqual(errors,[]);
  console.log('PASS · Emulator sign-in, verified admin sync, customer denied, reservation, confirmation and lost-reply recall recovery');
  await verifyBill(browser,password,staff);
 }finally{http.close();await browser.close();fs.rmSync(root,{recursive:true,force:true});await deleteApp(app);await deleteApp(fromFunctions('firebase-admin/app').getApp());}
}
async function verifyBill(browser,password,staff){
 const page=await browser.newPage();page.setDefaultTimeout(12000);
 const base='http://127.0.0.1:8197/';
 const config=JSON.stringify({projectId:project,apiKey:key,authDomain:'localhost'});
 const html=fs.readFileSync('invoices.html','utf8').replace(/const firebaseConfig=.*?;/,'const firebaseConfig='+config+';')
  .replace('auth.onAuthStateChanged(async user=>{',
    'auth.useEmulator("http://127.0.0.1:9099",{disableWarnings:true});db.useEmulator("127.0.0.1",8089);(async()=>{await auth.signInWithEmailAndPassword('+JSON.stringify(user.token.email)+',await window.qaPassword());auth.onAuthStateChanged(async user=>{')
  .replace("window.addEventListener('pagehide'", "})();window.addEventListener('pagehide'");
 await page.exposeFunction('qaPassword',()=>password);
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===base.slice(0,-1)&&url.pathname==='/invoices.html')return route.fulfill({contentType:'text/html',body:html});
  if(url.origin===base.slice(0,-1)&&url.pathname==='/erp/erp.css')return route.fulfill({path:'erp/erp.css'});
  if(url.hostname==='www.gstatic.com'&&/^firebase-(app|auth|firestore)-compat\.js$/.test(path.basename(url.pathname)))
    return route.fulfill({path:'node_modules/firebase/'+path.basename(url.pathname)});
  if(url.hostname==='127.0.0.1'&&['8089','9099'].includes(url.port))return route.continue();
  return route.abort();
 });
 await page.goto(base+'invoices.html');
 await page.locator('#list a').click();await page.waitForSelector('#bill:not([hidden])');
 assert.match(await page.innerText('#bill'),/WEB-000000001/);
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('Download PDF').click()]);
 assert.ok(fs.readFileSync(await download.path()).subarray(0,5).equals(Buffer.from('%PDF-')));
 await call('changeOrderStatus',staff,{id:webOrder.id,status:'Cancelled'});
 await page.reload();await page.locator('#status').filter({hasText:'unavailable'}).waitFor();
 assert.ok(await page.locator('#bill').isHidden());
 console.log('PASS · Owner order list, bill download and blocked re-download after cancellation');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
