const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const user={uid:'alice',email:'alice@example.com',displayName:'Alice',emailVerified:true};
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
  const context=vm.createContext({document,location,window:{location},firebase:{initializeApp(){},app:()=>({functions:()=>({httpsCallable:name=>async data=>{writes.push({key:name,data});return {data:{id:data.id}};}})}),auth:()=>auth,firestore:()=>({collection:ref})},
    console:{error(){}},localStorage:{removeItem(){}},setTimeout:()=>0,clearTimeout(){}});
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(script,context);
  function emit(u){auth.currentUser=u;observer(u);}
  const click=id=>el(id).handlers.click();
  const active=()=>subscriptions.filter(x=>!x.closed);
  const snapshot=(value,fromCache=false)=>Array.isArray(value)?({metadata:{fromCache},docs:value.map(v=>({id:v.id,data:()=>({pack:'10',pricePaise:v.mrp*100,...v})}))}):({exists:true,metadata:{fromCache},data:()=>({value})});
  const addItem=()=>vm.runInContext("cart.p1={id:'p1',name:'Sample',pack:'10',price:2500,qty:1};renderCart()",context);
  function ready(){
    if(file==='wholesale.html'){
      const permission=active().find(x=>x.key==='wholesale_access/alice');
      if(permission&&!active().some(x=>x.key==='wholesale_products'))permission.next({exists:true,metadata:{fromCache:false},data:()=>({approved:true,email:user.email})});
    }
    const cat=active().find(x=>(x.key==='retail_products'||x.key==='wholesale_products')||x.key==='wholesale_products'),set=active().find(x=>x.key.endsWith('/settings'));
    cat.next(snapshot([{id:'p1',name:'Sample',category:'otc',pack:'10',mrp:2500,stock:10}]));
    set.next(snapshot({upiId:'store@upi'}));
    addItem();
  }
  return {el,body,emit,active,subscriptions,writes,reads,redirects,click,snapshot,ready,
    setResponse:v=>{response=v;},addItem};
}
for(const file of ['retail.html','wholesale.html']){
  test(file+' denies unauthenticated access and blocks writes before server data',async()=>{
    const f=fixture(file);
    await f.click('placeOrderBtn');
    assert.equal(f.writes.length,0);
    f.emit(null);assert.equal(f.active().length,0);assert.equal(f.redirects.at(-1),file==='wholesale.html'?'wholesale-access.html':'login.html');assert.equal(f.body.style.visibility,'hidden');
    f.emit(user);assert.equal(f.active().length,file==='wholesale.html'?1:2);
    f.active()[0].next(f.snapshot([{id:'p1',name:'Cached',category:'otc',mrp:2500}],true));
    assert.equal(f.el('placeOrderBtn').disabled,true);
    await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  });
  test(file+' submits UID-owned order and cleans listeners on logout',async()=>{
    const f=fixture(file);f.emit(user);f.ready();
    assert.equal(f.el('placeOrderBtn').disabled,false);
    f.el('custPhone').value='9999999999';f.el('custAddress').value='Pickup';
    await f.click('placeOrderBtn');
    assert.equal(f.writes.length,1);
    const {key,data}=f.writes[0];assert.equal(key,'placeOnlineOrder');assert.equal(data.id,orderId);assert.equal(data.userId,undefined);
    assert.equal(data.store,file.startsWith('retail')?'retail':'wholesale');
    assert.equal(data.payMethod,'cod');assert.equal(data.items[0].productId,'p1');
    f.click('loginOpenBtn');const sub=f.active().find(x=>x.key==='orders');
    assert.equal(sub.filter.field,'userId');assert.equal(sub.filter.value,'alice');
    sub.next({metadata:{fromCache:false},docs:[{id:orderId,data:()=>({...data,userId:'alice',name:'other',items:[{name:'<img src=x>',qty:1}]})}]});
    assert.match(f.el('myOrdersList').innerHTML,/&lt;img src=x&gt;/);
    await f.click('logoutBtn');
    assert.equal(f.active().length,0);assert.equal(f.el('myOrdersList').textContent,'');
    assert.equal(f.el('custPhone').value,'');assert.equal(f.body.style.visibility,'hidden');
    sub.next({metadata:{fromCache:false},docs:[{id:orderId,data:()=>data}]});
    assert.equal(f.el('myOrdersList').textContent,'');
  });
  test(file+' denies foreign order rendering and stale catalog writes',async()=>{
    const f=fixture(file);f.emit(user);f.ready();
    f.el('trackOrderId').value=orderId;
    f.setResponse({exists:true,data:()=>({userId:'bob',items:[],total:500})});
    // Handler starts async lookup; allow promise continuation.
    f.click('trackLookupBtn');await new Promise(r=>setImmediate(r));
    assert.match(f.el('trackResult').innerHTML,/No order found/);
    assert.equal(f.reads[0].opts.source,'server');
    f.active().find(x=>(x.key==='retail_products'||x.key==='wholesale_products')).next(f.snapshot([{id:'p1',name:'Sample',category:'otc',mrp:3000,stock:10}]));
    f.el('custPhone').value='9999999999';f.el('custAddress').value='Pickup';
    await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  });
}

for(const file of ['retail.html','wholesale.html']){
 test(file+' rejects invalid phone, missing address, expired or unknown stock and renamed items',async()=>{
  const f=fixture(file);f.emit(user);f.ready();
  f.el('custPhone').value='abcdefghi';f.el('custAddress').value='Pickup';await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  f.el('custPhone').value='9999999999';f.el('custAddress').value='';await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  f.el('custAddress').value='Pickup';const cat=f.active().find(x=>(x.key==='retail_products'||x.key==='wholesale_products'));
  const product={id:'p1',name:'Sample',category:'otc',pack:'10',mrp:2500,stock:10};
  for(const patch of [{expiry:'2000-01'},{stock:null},{stock:0},{name:'Changed'},{pack:'20'}]){
   cat.next(f.snapshot([{...product,...patch}]));await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
  }
  cat.next(f.snapshot([product]));await f.click('placeOrderBtn');assert.equal(f.writes.length,1);
 });
}

test('wholesale denies nonapproved user and cached approval; revocation clears cart and listeners',async()=>{
 const f=fixture('wholesale.html');f.emit(user);
 const approval=f.active()[0];assert.equal(approval.key,'wholesale_access/alice');
 approval.next({exists:true,metadata:{fromCache:true},data:()=>({approved:true,email:user.email})});
 assert.equal(f.active().length,1);assert.equal(f.body.style.visibility,'hidden');
 approval.next({exists:true,metadata:{fromCache:false},data:()=>({approved:false,email:user.email})});
 assert.equal(f.active().length,0);assert.equal(f.redirects.at(-1),'wholesale-access.html');
 f.emit(user);f.ready();assert.equal(f.active().length,3);
 const current=f.active().find(x=>x.key==='wholesale_access/alice');
 current.next({exists:false,metadata:{fromCache:false}});
 assert.equal(f.active().length,0);assert.equal(f.body.style.visibility,'hidden');
 await f.click('placeOrderBtn');assert.equal(f.writes.length,0);
});
