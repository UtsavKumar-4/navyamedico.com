// Run: node --test tests/admin-auth.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname,'../admin.html'),'utf8');
const EMAIL = 'navyamedico2020@gmail.com';
const claims = {admin:true,email:EMAIL,email_verified:true};
function user(overrides = {}, tokenClaims = claims) {
  return {email:EMAIL,emailVerified:true,getIdTokenResult:async()=>({signInProvider:'password',claims:tokenClaims}),
    reload:async()=>{},getIdToken:async()=>'',sendEmailVerification:async()=>{},...overrides};
}
function fixture() {
  const elements = new Map();
  const listeners = [], writes = [];
  function element(id) {
    return {id,value:'',checked:false,hidden:false,disabled:false,style:{},dataset:{},
      textContent:'',innerHTML:'',handlers:{},classList:{contains:()=>true,add(){},remove(){}},
      addEventListener(event,fn){this.handlers[event]=fn;},reset(){},scrollIntoView(){}};
  }
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)) elements.set(id,element(id));
  const document = {getElementById:id=>elements.get(id)||null,querySelectorAll:()=>[],
    createElement:()=>element(''),body:{appendChild:e=>elements.set(e.id,e)}};
  function ref(key) {return {key,
    doc:id=>ref(key+'/'+id),orderBy:()=>ref(key),
    onSnapshot(options,next,error){assert.equal(options.includeMetadataChanges,true);
      const sub={key,next,error,closed:false};listeners.push(sub);return ()=>{sub.closed=true};},
    set:async value=>writes.push({key,value}),update:async value=>writes.push({key,value}),delete:async()=>writes.push({key,deleted:true})
  };}
  let observer;
  const auth = {currentUser:null,onIdTokenChanged(fn){observer=fn;},
    setPersistence:async v=>{auth.persistence=v;},signInWithEmailAndPassword:async()=>{},signOut:async()=>{await emit(null);}};
  const db={collection:ref,runTransaction:async fn=>fn({
    get:async r=>{
      const value=r.key==='orders/doc1'?{status:'Confirmed'}:r.key.startsWith('navya_medico/')?{value:[],updatedAt:1}:writes.findLast(x=>x.key===r.key)?.value;
      return {exists:!!value,data:()=>value};
    },set:(r,v)=>r.set(v),update:(r,v)=>r.update(v)})};
  const firestore=()=>db;firestore.FieldValue={serverTimestamp:()=>({toMillis:()=>1})};
  const context=vm.createContext({document,ShopOrders:require('../shop-orders.js'),ShopStock:require('../shop-stock.js'),confirm:()=>true,firebase:{initializeApp(_,name){assert.equal(name,'navya-admin');return {auth:()=>auth,firestore}},auth:{Auth:{Persistence:{SESSION:'session'}}},firestore},console:{error(){}},setTimeout:()=>0,clearTimeout(){}});
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) vm.runInContext(script,context);
  async function emit(u){auth.currentUser=u;await observer(u);}
  const el=id=>elements.get(id), click=id=>el(id).handlers.click(), submit=id=>el(id).handlers.submit({preventDefault(){}});
  const active=()=>listeners.filter(x=>!x.closed);
  const snapshot=(value,fromCache=false)=>({exists:true,metadata:{fromCache},data:()=>({value,updatedAt:1})});
  const orderSnapshot=(docs,fromCache=false)=>({docs,metadata:{fromCache}});
  return {auth,emit,el,click,submit,listeners,writes,active,snapshot,orderSnapshot};
}
test('unauthorized and insufficient claims never attach Firestore listeners or write',async()=>{
  const f=fixture();
  for(const u of [null,user({email:'other@example.com'}),user({emailVerified:false}),
    user({getIdTokenResult:async()=>({signInProvider:'phone',claims})}),
    user({},{}),user({},{...claims,admin:'true'}),user({},{...claims,email_verified:false}),
    user({},{...claims,email:'other@example.com'})]){
    await f.emit(u);
    assert.equal(f.el('adminMain').style.display,'none');
    await f.click('saveUpiBtn');await f.submit('medForm');
  }
  assert.equal(f.listeners.length,0);assert.equal(f.writes.length,0);
});
test('verified claimed admin attaches once; ignores cached state; writes after server snapshots; logout clears and detaches',async()=>{
  const f=fixture(),u=user();await f.emit(u);
  assert.equal(f.active().length,6);assert.equal(f.el('adminMain').style.display,'block');
  await f.emit(u);assert.equal(f.listeners.length,6);
  const [catalog,wholesale,settings,orders]=f.active();
  settings.next(f.snapshot({upiId:'cached'},true));await f.click('saveUpiBtn');
  assert.equal(f.writes.length,0);assert.equal(f.el('upiIdInput').value,'');
  wholesale.next(f.snapshot([]));
  catalog.next(f.snapshot([{id:'p1',name:'<img src=x>',mrp:10,stock:10}]));
  assert.match(f.el('medTableBody').innerHTML,/&lt;img src=x&gt;/);
  settings.next(f.snapshot({upiId:'existing'}));
  orders.next(f.orderSnapshot([{id:'doc1',data:()=>({id:'fake',name:'<script>',address:'<img>',status:'Confirmed',total:10,items:[{name:'Sample',pack:'<b>',qty:1,price:10}]})}]));
  assert.match(f.el('ordersTableBody').innerHTML,/doc1/);
  assert.match(f.el('ordersTableBody').innerHTML,/&lt;script&gt;/);
  assert.match(f.el('ordersTableBody').innerHTML,/&lt;img&gt;/);
  assert.match(f.el('ordersTableBody').innerHTML,/&lt;b&gt;/);
  f.el('upiIdInput').value='merchant@upi';await f.click('saveUpiBtn');
  assert.equal(f.writes[0].key,'navya_medico/settings');
  f.el('medName').value='New';f.el('medMrp').value='20';await f.submit('medForm');
  assert.equal(f.writes[1].key,'navya_medico/catalog');
  await f.el('ordersTableBody').handlers.change({target:{classList:{contains:()=>true},value:'Packed',closest:()=>({dataset:{orderId:'doc1'}})}});
  assert.equal(f.writes[2].key,'orders/doc1');
  await f.click('adminLogoutBtn');
  assert.equal(f.active().length,0);assert.equal(f.el('adminMain').style.display,'none');
  assert.equal(f.el('upiIdInput').value,'');assert.equal(f.el('medTableBody').textContent,'');
  settings.next(f.snapshot({upiId:'stale'}));assert.equal(f.el('upiIdInput').value,'');
  await f.click('saveUpiBtn');assert.equal(f.writes.length,3);
});
test('email verification and claim refresh',async()=>{
  const f=fixture();let sent=0,refreshed=0;
  const u=user({emailVerified:false,sendEmailVerification:async()=>{sent++},reload:async()=>{u.emailVerified=true},getIdToken:async force=>{assert.equal(force,true);refreshed++}});
  await f.emit(u);await f.click('sendVerificationBtn');assert.equal(sent,1);
  assert.equal(f.active().length,0);await f.click('refreshAccessBtn');assert.equal(refreshed,1);
  assert.equal(f.active().length,6);
});
test('revoked claim and Firestore errors clear access',async()=>{
  const f=fixture(),u=user();await f.emit(u);
  u.getIdTokenResult=async()=>({signInProvider:'password',claims:{...claims,admin:false}});await f.emit(u);
  assert.equal(f.active().length,0);assert.equal(f.el('adminMain').style.display,'none');
  u.getIdTokenResult=async()=>({signInProvider:'password',claims});await f.emit(u);
  f.active()[0].error(Error('permission-denied'));
  assert.equal(f.active().length,0);assert.equal(f.el('adminMain').style.display,'none');
});
test('pending token result after logout cannot reopen dashboard',async()=>{
  const f=fixture();let resolve;const u=user({getIdTokenResult:()=>new Promise(r=>{resolve=r})});
  const pending=f.emit(u);await f.click('switchAccountBtn');resolve({claims});await pending;
  assert.equal(f.active().length,0);assert.equal(f.el('adminMain').style.display,'none');
});

test('admin cached snapshot revokes write readiness and invalid stock is rejected',async()=>{
 const f=fixture();await f.emit(user());
 const [catalog,wholesale,settings,orders]=f.active();wholesale.next(f.snapshot([]));orders.next(f.orderSnapshot([]));
 settings.next(f.snapshot({upiId:'store@upi'}));
 settings.next(f.snapshot({upiId:'store@upi'},true));
 await f.click('saveUpiBtn');assert.equal(f.writes.length,0);
 catalog.next(f.snapshot([]));f.el('medName').value='Sample';f.el('medMrp').value='500';f.el('medStock').value='1.5';
 await f.submit('medForm');assert.equal(f.writes.length,0);
});
test('admin rejects concurrent shared document changes',async()=>{
 const f=fixture();await f.emit(user());const [catalog,wholesale,settings,orders]=f.active();wholesale.next(f.snapshot([]));orders.next(f.orderSnapshot([]));
 catalog.next({exists:true,metadata:{fromCache:false},data:()=>({value:[],updatedAt:2})});
 f.el('medName').value='Sample';f.el('medMrp').value='500';await f.submit('medForm');
 assert.equal(f.writes.length,0);
});

test('admin can approve and revoke dealer, and separate wholesale catalogue writes',async()=>{
 const f=fixture();await f.emit(user());const wholesale=f.active().find(x=>x.key.endsWith('/wholesale_catalog'));
 const [cat,,settings,orders,requests,decisions]=f.active();
 cat.next(f.snapshot([]));orders.next(f.orderSnapshot([]));requests.next(f.orderSnapshot([]));decisions.next(f.orderSnapshot([]));
 wholesale.next(f.snapshot([]));f.el('catalogMode').handlers.change({target:{value:'wholesale_catalog'}});
 f.el('medName').value='Wholesale product';f.el('medMrp').value='500';await f.submit('medForm');
 assert.equal(f.writes[0].key,'navya_medico/wholesale_catalog');
 f.el('dealerUid').value='dealer123';f.el('dealerEmail').value='dealer@example.com';await f.click('approveDealerBtn');
 assert.equal(f.writes[1].key,'wholesale_access/dealer123');assert.equal(f.writes[1].value.approved,true);
 decisions.next(f.orderSnapshot([{id:'dealer123',data:()=>f.writes[1].value}]));f.el('dealerUid').value='dealer123';
 await f.click('revokeDealerBtn');assert.equal(f.writes[2].value.approved,false);assert.equal(f.writes[2].value.decision,'revoked');
 await f.emit(null);await f.click('approveDealerBtn');assert.equal(f.writes.length,3);
});

test('admin sign-in uses a separate session and clears the password field',async()=>{
 const f=fixture();await f.emit(null);
 f.el('adminEmail').value=EMAIL;f.el('passInput').value='example';
 await f.submit('adminLoginForm');
 assert.equal(f.auth.persistence,'session');assert.equal(f.el('passInput').value,'');
});
