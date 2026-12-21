const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const user={uid:'alice',email:'alice@example.com',displayName:'Alice',emailVerified:true,getIdTokenResult:async()=>({signInProvider:'password',claims:{email:'alice@example.com',email_verified:true}})};
const orderId='NM12345678901234567890';
function fixture(file){
  const html=fs.readFileSync(path.join(__dirname,'..',file),'utf8'),elements=new Map(),subscriptions=[],writes=[],reads=[],redirects=[];
  let response={exists:false,metadata:{fromCache:false}}, observer;
  function elem(id){
    let content='';
    return {id,value:'',checked:false,style:{},dataset:{},disabled:false,handlers:{},
      get textContent(){return content;},set textContent(v){content=String(v);},
      get innerHTML(){return content;},set innerHTML(v){content=String(v);},
      classList:{add(){},remove(){},toggle(){},contains(){return false;}},
      addEventListener(k,f){this.handlers[k]=f;},scrollIntoView(){}};
  }
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g))elements.set(id,elem(id));
  const el=id=>elements.get(id), cod={value:'cod',checked:true},upi={value:'upi',checked:false},body=elem('body');
  const document={body,getElementById:id=>el(id)||null,querySelectorAll:()=>[],
    querySelector:q=>q.includes('value="upi"')?upi:q.includes('value="cod"')?cod:cod,
    createElement:()=>elem(''),};
  body.appendChild=e=>elements.set(e.id,e);
  function ref(key,filter){
    return {id:'12345678901234567890',
      doc:(id='12345678901234567890')=>ref(key+'/'+id),
      where:(field,op,value)=>ref(key,{field,op,value}),
      onSnapshot(options,next,error){assert.equal(options.includeMetadataChanges,true);
        const sub={key,filter,next,error,closed:false};subscriptions.push(sub);return ()=>{sub.closed=true};},
      set:async data=>{writes.push({key,data});},get:async opts=>{reads.push({key,opts});return response;}
    };
  }
  const auth={currentUser:null,onAuthStateChanged(fn){observer=fn;},async signOut(){emit(null);}};
  const location={replace:url=>redirects.push(url),reload(){}};
  let serverRows;
  const db={collection:ref,runTransaction:async fn=>fn({
    get:async()=>({exists:true,data:()=>({value:serverRows})}), set:(r,v)=>r.set(v)
  })};
  const context=vm.createContext({ShopAccess:require("../shop-access.js"),document,ShopOrders:require('../shop-orders.js'),ShopStock:require("../shop-stock.js"),location,window:{location},firebase:{initializeApp(){},auth:()=>auth,firestore:()=>db},
    console:{error(){}},localStorage:{removeItem(){}},setTimeout:()=>0,clearTimeout(){}});
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(script,context);
  function emit(u){auth.currentUser=u;return observer(u);}
  const click=id=>el(id).handlers.click();
  const active=()=>subscriptions.filter(x=>!x.closed);
  const snapshot=(value,fromCache=false)=>({exists:true,metadata:{fromCache},data:()=>({value})});
  const addItem=()=>vm.runInContext("cart.p1={id:'p1',name:'Sample',pack:'10',price:2500,qty:1};renderCart()",context);
  function ready(){
    if(file==='wholesale.html'){
      const permission=active().find(x=>x.key==='wholesale_access/alice');
      if(permission&&!active().some(x=>x.key.endsWith('/wholesale_catalog')))permission.next({exists:true,metadata:{fromCache:false},data:()=>({approved:true,email:user.email})});
    }
    const cat=active().find(x=>(x.key.endsWith('/catalog')||x.key.endsWith('/wholesale_catalog'))||x.key.endsWith('/wholesale_catalog')),set=active().find(x=>x.key.endsWith('/settings'));
    serverRows=[{id:'p1',name:'Sample',category:'otc',pack:'10',mrp:2500,stock:10}];
    cat.next(snapshot(serverRows));
    set.next(snapshot({upiId:'store@upi'}));
    addItem();
  }
  return {el,body,emit,active,subscriptions,writes,reads,redirects,click,snapshot,ready,
    setResponse:v=>{response=v;},setServerStock:n=>{serverRows[0]={...serverRows[0],stock:n};},addItem};
}
for(const file of ['retail.html','wholesale.html']){
  test(file+' denies unauthenticated access and blocks writes before server data',async()=>{
    const f=fixture(file);
    await f.click('placeOrderBtn');
    assert.equal(f.writes.length,0);
    f.emit(null);assert.equal(f.active().length,0);assert.equal(f.redirects.at(-1),file==='wholesale.html'?'wholesale-access.html':'login.html?next=retail');assert.equal(f.body.style.visibility,'hidden');
    await f.emit(user);assert.equal(f.active().length,file==='wholesale.html'?1:2);
    f.active()[0].next(f.snapshot([{id:'p1',name:'Cached',category:'otc',mrp:2500}],true));
    assert.equal(f.el('placeOrderBtn').disabled,true);
    await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  });
  test(file+' submits UID-owned order and cleans listeners on logout',async()=>{
    const f=fixture(file);await f.emit(user);f.ready();
    assert.equal(f.el('placeOrderBtn').disabled,false);
    f.el('custPhone').value='9999999999';f.el('custAddress').value='Pickup';
    await f.click('placeOrderBtn');
    assert.equal(f.writes.length,1);
    const {key,data}=f.writes[0];assert.equal(key,'orders/'+orderId);assert.equal(data.userId,'alice');
    assert.equal(data.store,file.startsWith('retail')?'retail':'wholesale');
    assert.equal(data.paymentStatus,'Cash on Delivery');assert.equal(data.items[0].productId,'p1');
    f.click('loginOpenBtn');const sub=f.active().find(x=>x.key==='orders');
    assert.equal(sub.filter.field,'userId');assert.equal(sub.filter.value,'alice');
    sub.next({metadata:{fromCache:false},docs:[{id:orderId,data:()=>({...data,name:'other',items:[{name:'<img src=x>',qty:1}]})}]});
    assert.match(f.el('myOrdersList').innerHTML,/&lt;img src=x&gt;/);
    await f.click('logoutBtn');
    assert.equal(f.active().length,0);assert.equal(f.el('myOrdersList').textContent,'');
    assert.equal(f.el('custPhone').value,'');assert.equal(f.body.style.visibility,'hidden');
    sub.next({metadata:{fromCache:false},docs:[{id:orderId,data:()=>data}]});
    assert.equal(f.el('myOrdersList').textContent,'');
  });
  test(file+' denies foreign order rendering and stale catalog writes',async()=>{
    const f=fixture(file);await f.emit(user);f.ready();
    if(file==='retail.html'){
      assert.equal(f.el('trackOpenBtn'),undefined);
      assert.equal(f.el('trackResult'),undefined);
      f.click('ocOrdersBtn');
      f.active().find(x=>x.key==='orders').next({metadata:{},docs:[{id:orderId,data:()=>({userId:'bob',store:'retail',total:500})}]});
      assert.doesNotMatch(f.el('myOrdersList').innerHTML,/₹500/);
    }else{
      f.el('trackOrderId').value=orderId;
      f.setResponse({exists:true,data:()=>({userId:'bob',items:[],total:500})});
      // Handler starts async lookup; allow promise continuation.
      f.click('trackLookupBtn');await new Promise(r=>setImmediate(r));
      assert.match(f.el('trackResult').innerHTML,/No order found/);
      assert.equal(f.reads[0].opts.source,'server');
    }
    f.active().find(x=>(x.key.endsWith('/catalog')||x.key.endsWith('/wholesale_catalog'))).next(f.snapshot([{id:'p1',name:'Sample',category:'otc',mrp:3000,stock:10}]));
    f.el('custPhone').value='9999999999';
    await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  });
}

for(const file of ['retail.html','wholesale.html']){
 test(file+' rejects invalid phone, missing address, expired or unknown stock and renamed items',async()=>{
  const f=fixture(file);await f.emit(user);f.ready();
  f.el('custPhone').value='abcdefghi';f.el('custAddress').value='Pickup';await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  f.el('custPhone').value='9999999999';f.el('custAddress').value='';await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  f.el('custAddress').value='Pickup';const cat=f.active().find(x=>(x.key.endsWith('/catalog')||x.key.endsWith('/wholesale_catalog')));
  const product={id:'p1',name:'Sample',category:'otc',pack:'10',mrp:2500,stock:10};
  for(const patch of [{expiry:'2000-01'},{stock:null},{stock:0},{name:'Changed'},{pack:'20'}]){
   cat.next(f.snapshot([{...product,...patch}]));await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  }
  cat.next(f.snapshot([product]));await f.click('placeOrderBtn');assert.equal(f.writes.length,1);
 });
}

test('wholesale denies nonapproved user and cached approval; revocation clears cart and listeners',async()=>{
 const f=fixture('wholesale.html');await f.emit(user);
 const approval=f.active()[0];assert.equal(approval.key,'wholesale_access/alice');
 approval.next({exists:true,metadata:{fromCache:true},data:()=>({approved:true,email:user.email})});
 assert.equal(f.active().length,1);assert.equal(f.body.style.visibility,'hidden');
 approval.next({exists:true,metadata:{fromCache:false},data:()=>({approved:false,email:user.email})});
 assert.equal(f.active().length,0);assert.equal(f.redirects.at(-1),'wholesale-access.html');
 await f.emit(user);f.ready();assert.equal(f.active().length,3);
 const current=f.active().find(x=>x.key==='wholesale_access/alice');
 current.next({exists:false,metadata:{fromCache:false}});
 assert.equal(f.active().length,0);assert.equal(f.body.style.visibility,'hidden');
 await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
});

for(const file of ['retail.html','wholesale.html']) {
  test(file+' rechecks stock at checkout even if the open cart has not received a snapshot',async()=>{
    const f=fixture(file);await f.emit(user);f.ready();
    f.el('custPhone').value='9999999999';f.el('custAddress').value='Pickup';
    f.setServerStock(0);assert.equal(f.el('placeOrderBtn').disabled,false);
    await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
    assert.match(f.el('nmToast').textContent,/stock changed/);
  });
  test(file+' hides cached or stale history and cancels only eligible owner orders',async()=>{
    const f=fixture(file);await f.emit(user);f.ready();f.click('loginOpenBtn');
    const history=f.active().find(x=>x.key==='orders');
    const data={userId:'alice',store:file.split('.')[0],items:[{name:'Sample',qty:2,pack:'<b>',price:250}],
      status:'Placed',payMethod:'cod',paymentStatus:'Cash on Delivery',total:500,createdAt:500};
    const docs=[{}, {stockApplied:true}, {status:'Confirmed'}, {userId:'bob',total:999},
      {store:'invalid',total:777}, {payMethod:'upi',paymentStatus:'Paid'},
      {status:'Cancelled',total:400,createdAt:1000}].map((patch,i)=>({
        id:'NM'+String(900+i).padStart(20,'0'),data:()=>({...data,...patch})
      }));
    const html=()=>f.el('myOrdersList').innerHTML;
    for(const metadata of [{fromCache:true},{hasPendingWrites:true}]){
      history.next({metadata,docs});
      assert.doesNotMatch(html(),/Sample|data-cancel-order/);
    }
    history.next({metadata:{},docs});
    assert.equal(html().match(/data-cancel-order=/g).length,1);
    assert.doesNotMatch(html(),/₹999|₹777|<b>Sample/);
    assert.match(html(),/&lt;b&gt;/);
    assert(html().indexOf('₹400')<html().indexOf('₹500'));
    f.click('accountCloseBtn');
    history.next({metadata:{},docs});assert.equal(html(),'');assert(history.closed);
  });
  if(file==='wholesale.html')test(file+' only follows an owned order in this store and clears tracking on close',async()=>{
    const f=fixture(file);await f.emit(user);f.ready();
    f.el('trackOrderId').value=orderId;
    const data={userId:'alice',store:file.split('.')[0],items:[],status:'Placed',total:2000,
      payMethod:'upi',paymentStatus:'Pending online payment'};
    f.setResponse({exists:true,data:()=>data});
    f.click('trackLookupBtn');await new Promise(r=>setImmediate(r));
    const sub=f.active().find(x=>x.key==='orders/'+orderId);
    const view=()=>f.el('trackResult').innerHTML;
    const update=(patch={})=>sub.next({exists:true,metadata:{},data:()=>({...data,...patch})});
    update();assert.match(view(),/data-cancel-order/);
    update({paymentStatus:'Paid'});assert.doesNotMatch(view(),/data-cancel-order/);
    assert.match(view(),/tel:/);
    update({store:'different'});assert.doesNotMatch(view(),/₹2000/);
    f.click('trackCloseBtn');update();assert.equal(view(),'');assert(sub.closed);
  });
  test(file+' distinguishes exhausted stock from invalid or expired products and blocks the cart',async()=>{
    const f=fixture(file);await f.emit(user);f.ready();
    const cat=f.active().find(x=>x.key.endsWith('catalog'));
    const product={id:'p1',name:'Sample',category:'otc',pack:'10',mrp:2500,stock:10};
    const update=patch=>cat.next(f.snapshot([{...product,...patch}]));
    update({stock:0});
    assert.match(f.el('productGrid').innerHTML,/Out of stock/);
    assert.match(f.el('cartItems').innerHTML,/Out of stock/);
    assert.equal(f.el('placeOrderBtn').disabled,true);
    update({expiry:'2000-01'});
    assert.match(f.el('productGrid').innerHTML,/Unavailable/);
    assert.doesNotMatch(f.el('productGrid').innerHTML,/Out of stock/);
    update({});
    assert.equal(f.el('placeOrderBtn').disabled,false);
  });
}

test('incomplete or inconsistent identity never starts a storefront subscription',async()=>{
  for(const file of ['retail.html','wholesale.html']){
    const f=fixture(file);
    for(const patch of [
      {emailVerified:false},
      {getIdTokenResult:async()=>({signInProvider:'phone',claims:{email:user.email,email_verified:true}})},
      {getIdTokenResult:async()=>({signInProvider:'password',claims:{email:'other@example.com',email_verified:true}})},
      {getIdTokenResult:async()=>{throw Error('offline')}}
    ]){
      await f.emit({...user,...patch});
      assert.equal(f.body.style.visibility,'hidden');
      assert.equal(f.active().length,0);
    }
  }
});

test('UPI references use saved order IDs and reject malformed, paid, cancelled and foreign receipts',()=>{
  const S=require('../shop-orders.js');
  const o={id:orderId,userId:'alice',store:'retail',total:522.35,payMethod:'upi',
    paymentStatus:'Pending online payment',status:'Placed'};
  const link=new URL(S.upiUrl('shop@upi',o,user.uid));
  for(const [key,value] of Object.entries({tn:orderId,tr:orderId,am:'522.35',cu:'INR',pa:'shop@upi'}))
    assert.equal(link.searchParams.get(key),value);
  for(const patch of [{userId:'bob'},{status:'Confirmed'},{status:'Cancelled'},{total:-1},
    {total:Infinity},{id:'NM&pa=other@upi'},{paymentStatus:'Paid'},{payMethod:'cod'}]){
    assert.equal(S.upiUrl('shop@upi',{...o,...patch},user.uid),'');
  }
  assert.equal(S.upiUrl('shop@upi&am=1',o,user.uid),'');
  assert(!S.receipt(o,user.uid,false,'').includes('upi://'));
});

test('a restored pending UPI receipt loses its link when settings or the live order become stale',async()=>{
  const f=fixture('retail.html'); await f.emit(user); f.ready(); f.click('loginOpenBtn');
  const history=f.active().find(x=>x.key==='orders');
  const settings=f.active().find(x=>x.key.endsWith('/settings'));
  const order={userId:'alice',store:'retail',total:500,payMethod:'upi',paymentStatus:'Pending online payment',status:'Placed'};
  const snap={metadata:{},docs:[{id:orderId,data:()=>order}]};
  const shown=()=>f.el('myOrdersList').innerHTML.includes('upi://pay');
  history.next(snap);assert(shown());
  settings.next(f.snapshot({upiId:'test@upi'},true));assert(!shown());
  settings.next(f.snapshot({upiId:'test@upi'}));assert(shown());
  history.next({...snap,metadata:{fromCache:true}});assert(!shown());
  settings.next(f.snapshot({upiId:'test@upi'}));assert(!shown());
  f.click('accountCloseBtn');history.next(snap);assert(!shown());
});
