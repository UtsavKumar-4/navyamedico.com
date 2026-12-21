const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function fixture(file){
 const html=fs.readFileSync(file,'utf8'), nodes=new Map(), redirects=[];
 const el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',innerHTML:'',disabled:false,hidden:false,classList:{toggle(){}},handlers:{},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn},checkValidity(){return true}});return nodes.get(id)};
 let observer, response={exists:false,metadata:{fromCache:false}};
 const auth={currentUser:null,onAuthStateChanged(fn){observer=fn},signInWithEmailAndPassword:async()=>{},createUserWithEmailAndPassword:async()=>{},signInWithPopup:async()=>{},sendPasswordResetEmail:async()=>{}};
 const authFactory=()=>auth;authFactory.GoogleAuthProvider=function(){};
 const ctx=vm.createContext({ShopAccess:require("../shop-access.js"),document:{getElementById:el},firebase:{apps:[],initializeApp(){},auth:authFactory,firestore:()=>({collection:()=>({doc:()=>({get:async()=>response})})})},location:{replace:url=>redirects.push(url)},alert(){}});
 for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(script,ctx);
 if(file==='login.html'){
   vm.runInContext(fs.readFileSync('login.js','utf8'),ctx);
 }
 return {el,auth,emit:user=>{auth.currentUser=user;return observer(user)},redirects,setResponse:v=>{response=v;}};
}
test('homepage displays hostile account name only as text',()=>{
 const f=fixture('index.html'),name='<img src=x onerror=alert(1)>';f.emit({displayName:name,email:'sample@example.com',emailVerified:true,phoneNumber:'+919000000011'});
 assert.equal(f.el('homeAccountName').textContent,name);assert.ok(!f.el('authArea').innerHTML.includes(name));
});
test('login switch works immediately, reset is neutral and duplicate requests are blocked',async()=>{
 const f=fixture('login.html');await f.emit(null);f.el('switchLink').onclick({preventDefault(){}});assert.equal(f.el('submitBtn').textContent,'Create account');
 f.el('switchLink').onclick();f.el('email').value='sample@example.com';
 f.auth.sendPasswordResetEmail=async()=>{throw {code:'auth/user-not-found'}};
 await f.el('forgotBtn').onclick();assert.match(f.el('message').textContent,/If an account exists/);
 let resolve,calls=0;f.auth.signInWithEmailAndPassword=()=>{calls++;return new Promise(r=>resolve=r)};
 f.el('password').value='password';const submit=f.el('authForm').handlers.submit;
 const pending=submit({preventDefault(){}});await submit({preventDefault(){}});assert.equal(calls,1);resolve();await pending;assert.equal(f.el('password').value,'');
});
test('dashboard gates account and clears identity on logout',async()=>{
 const f=fixture('dashboard.html');
 await f.emit({email:'sample@example.com',emailVerified:true});
 assert.equal(f.el('accountMain').hidden,true);
 await f.emit({email:'sample@example.com',emailVerified:true,phoneNumber:'+919000000011',
   getIdTokenResult:async()=>({claims:{email:'sample@example.com',email_verified:true,phone_number:'+919000000011'}})});
 assert.equal(f.el('accountMain').hidden,false);
 await f.emit(null);assert.equal(f.el('accountMain').hidden,true);assert.equal(f.el('userEmail').textContent,'');assert.equal(f.redirects.at(-1),'login.html');
});

test('wholesale access page has no signup; only approved verified account redirects',async()=>{
 const f=fixture('wholesale-access.html'),u={uid:'dealer',email:'dealer@example.com',emailVerified:true,phoneNumber:'+919000000011',getIdTokenResult:async()=>({signInProvider:'password',claims:{phone_number:'+919000000011',email:'dealer@example.com',email_verified:true}})};
 await f.emit(null);assert.equal(f.el('dealerLogin').hidden,false);
 await f.emit({...u,emailVerified:false});assert.match(f.el('message').textContent,/Verify your email/);
 await f.emit(u);assert.match(f.el('message').textContent,/not approved/);
 f.setResponse({exists:true,metadata:{fromCache:true},data:()=>({email:u.email,approved:true})});
 await f.emit(u);assert.equal(f.redirects.length,0);
 f.setResponse({exists:true,metadata:{fromCache:false},data:()=>({email:u.email,approved:true})});
 await f.emit(u);assert.equal(f.redirects.at(-1),'wholesale.html');
 const html=fs.readFileSync('wholesale-access.html','utf8');assert.ok(!html.includes('createUserWithEmailAndPassword'));
});

test('verified identity and login return destination must both be checked',async()=>{
 const f=fixture('login.html');
 const u={email:'sample@example.com',emailVerified:true,phoneNumber:'+919000000011',
   getIdTokenResult:async()=>({claims:{email:'other@example.com',email_verified:true,phone_number:'+919000000011'}})};
 await f.emit(u);
 assert.equal(f.el('retryAccount').hidden,false);
 assert.equal(f.redirects.length,0);
 u.getIdTokenResult=async()=>({claims:{email:u.email,email_verified:true,phone_number:u.phoneNumber}});
 await f.emit(u);
 assert.deepEqual(f.redirects,['dashboard.html']);
});
test('unlinked wholesale accounts stay outside the enquiry and price list until OTP completion',async()=>{
 const f=fixture('wholesale-access.html');
 await f.emit({uid:'dealer',email:'dealer@example.com',emailVerified:true});
 assert.equal(f.el('requestForm').hidden,true);
 assert.equal(f.el('finishVerification').hidden,false);
 assert.deepEqual(f.redirects,[]);
});
