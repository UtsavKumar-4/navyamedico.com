const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
function fixture(){
 const html=fs.readFileSync('operations.html','utf8'),map=new Map(),calls=[],subs=[];let callback;
 function node(tag='div'){return {tag,value:'',textContent:'',hidden:false,disabled:false,children:[],handlers:{},dataset:{},get options(){return this.children},append(...n){this.children.push(...n)},replaceChildren(...n){this.children=n},setAttribute(){},querySelectorAll(){return []},addEventListener(k,f){this.handlers[k]=f},reset(){}}}
 const el=id=>{if(!map.has(id))map.set(id,node());return map.get(id)};
 const auth={currentUser:null,onIdTokenChanged(fn){callback=fn;},signOut:async()=>{}};
 const ref=key=>({id:'pos-1234567890123456789',doc:()=>ref(key),orderBy:()=>ref(key),limit:()=>ref(key),onSnapshot(opts,next,error){const s={key,next,error,closed:false};subs.push(s);return ()=>s.closed=true;}});
 const db={collection:ref};
 const firebase={initializeApp(){},auth:()=>auth,firestore:()=>db,app:()=>({functions:()=>({httpsCallable:name=>async data=>{calls.push({name,data});return {data:{id:data.id,totalPaise:5000,paymentStatus:'Staff confirmed receipt'}};}})})};
 const ctx=vm.createContext({document:{getElementById:el,createElement:node,querySelectorAll:()=>[]},firebase,window:{print(){}},location:{replace(){}},console});
 for(const [,s] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(s,ctx);
 return {el,calls,subs,emit:async u=>{auth.currentUser=u;await callback(u)}};
}
const admin={email:'navyamedico2020@gmail.com',getIdTokenResult:async()=>({claims:{admin:true,email_verified:true,email:'navyamedico2020@gmail.com'}})};
test('POS UI denies ordinary account and saves counter bill through callable only',async()=>{const f=fixture();await f.emit(null);assert.equal(f.el('workspace').hidden,true);await f.emit({getIdTokenResult:async()=>({claims:{}})});assert.equal(f.subs.length,0);await f.emit(admin);assert.equal(f.el('workspace').hidden,false);
const stock=f.subs.find(s=>s.key==='inventory_batches');stock.next({metadata:{fromCache:false},docs:[{id:'p1',data:()=>({name:'Sample',pack:'Strip',batch:'B1',stock:5,expiry:'2099-12',retailPaise:5000,wholesalePaise:1000,purchasePaise:800,mrpPaise:5000})}]});
f.el('saleStore').value='retail';f.el('posProduct').value='p1';f.el('posQty').value='1';f.el('addLine').onclick();assert.equal(f.el('billTotal').textContent,'₹50.00');f.el('payMethod').value='cash';f.el('paymentReceived').checked=true;await f.el('billingForm').onsubmit({preventDefault(){},target:f.el('billingForm')});assert.equal(f.calls[0].name,'createPosInvoice');assert.equal(f.calls[0].data.items[0].expectedPricePaise,5000);assert.equal(f.el('receipt').hidden,false);await f.emit(null);assert.equal(f.el('workspace').hidden,true);assert.ok(f.subs.every(s=>s.closed));});
