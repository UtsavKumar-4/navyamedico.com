const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function fixture(file){
 const html=fs.readFileSync(file,'utf8'), nodes=new Map(), redirects=[];
 const el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',innerHTML:'',disabled:false,hidden:false,classList:{toggle(){}},handlers:{},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn},checkValidity(){return true}});return nodes.get(id)};
 let observer, response={exists:false,metadata:{fromCache:false}};
 const auth={onAuthStateChanged(fn){observer=fn},signInWithEmailAndPassword:async()=>{},createUserWithEmailAndPassword:async()=>{},signInWithPopup:async()=>{},sendPasswordResetEmail:async()=>{}};
 const authFactory=()=>auth;authFactory.GoogleAuthProvider=function(){};
 const ctx=vm.createContext({document:{getElementById:el},firebase:{apps:[],initializeApp(){},auth:authFactory,firestore:()=>({collection:()=>({doc:()=>({get:async()=>response})})})},location:{replace:url=>redirects.push(url)},alert(){}});
 for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(script,ctx);
 return {el,auth,emit:user=>{auth.currentUser=user;return observer(user)},redirects,setResponse:v=>{response=v;}};
}
test('homepage displays hostile account name only as text',()=>{
 const f=fixture('index.html'),name='<img src=x onerror=alert(1)>';f.emit({displayName:name});
 assert.equal(f.el('homeAccountName').textContent,'👤 '+name);assert.ok(!f.el('authArea').innerHTML.includes(name));
});
test('login switch works immediately, reset is neutral and duplicate requests are blocked',async()=>{
 const f=fixture('login.html');f.el('switchLink').onclick({preventDefault(){}});assert.equal(f.el('submitBtn').textContent,'Create account');
 f.el('loginTab').onclick();f.el('email').value='sample@example.com';
 f.auth.sendPasswordResetEmail=async()=>{throw {code:'auth/user-not-found'}};
 await f.el('forgotBtn').onclick();assert.match(f.el('message').textContent,/If an account exists/);
 let resolve,calls=0;f.auth.signInWithEmailAndPassword=()=>{calls++;return new Promise(r=>resolve=r)};
 f.el('password').value='password';const submit=f.el('authForm').handlers.submit;
 const pending=submit({preventDefault(){}});await submit({preventDefault(){}});assert.equal(calls,1);resolve();await pending;assert.equal(f.el('password').value,'');
});
test('dashboard gates account and clears identity on logout',()=>{
 const f=fixture('dashboard.html');f.emit({email:'sample@example.com'});assert.equal(f.el('accountMain').hidden,false);
 f.emit(null);assert.equal(f.el('accountMain').hidden,true);assert.equal(f.el('userEmail').textContent,'');assert.equal(f.redirects.at(-1),'login.html');
});

test('wholesale access page has no signup; only approved verified account redirects',async()=>{
 const f=fixture('wholesale-access.html'),u={uid:'dealer',email:'dealer@example.com',emailVerified:true,getIdTokenResult:async()=>({signInProvider:'password',claims:{email:'dealer@example.com',email_verified:true}})};
 await f.emit(null);assert.equal(f.el('dealerLogin').hidden,false);
 await f.emit({...u,emailVerified:false});assert.match(f.el('message').textContent,/Verify your email/);
 await f.emit(u);assert.match(f.el('message').textContent,/not approved/);
 f.setResponse({exists:true,metadata:{fromCache:true},data:()=>({email:u.email,approved:true})});
 await f.emit(u);assert.equal(f.redirects.length,0);
 f.setResponse({exists:true,metadata:{fromCache:false},data:()=>({email:u.email,approved:true})});
 await f.emit(u);assert.equal(f.redirects.at(-1),'wholesale.html');
 const html=fs.readFileSync('wholesale-access.html','utf8');assert.ok(!html.includes('createUserWithEmailAndPassword'));
});
