'use strict';
// The downloadable pilot is local-only. The builder can compile a separate
// staging copy with one allow-listed Firebase project. No provider secrets.
const CounterLink=(()=>{
  const config=null;
  let token=null;
  async function json(url,data,headers={}){
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},
      credentials:'omit',cache:'no-store',redirect:'error',body:JSON.stringify(data),signal:AbortSignal.timeout(35000)});
    const body=await response.json();
    if(!response.ok||body.error)throw Error(body.error?.message||'Could not sync. Check the staging sign-in.');
    return body;
  }
  async function login(email,password){
    if(!config)throw Error('Local edition. No server configured.');
    const r=await json('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+config.key,
      {email,password,returnSecureToken:true});
    if(!r.idToken)throw Error('Admin sign-in failed.');
    token=r.idToken;
  }
  async function call(data){
    if(!config||!token)throw Error('Sign in to staging first.');
    try{
      const r=await json('https://asia-south1-'+config.project+'.cloudfunctions.net/erpSync',{data},{Authorization:'Bearer '+token});
      if(!r.result)throw Error('Missing sync result.');
      return r.result;
    }catch(error){
      if(/unauthenticated|permission|authoriz|verified admin/i.test(error.message))token=null;
      throw error;
    }
  }
  return {project:config?.project,connected:()=>!!token,logout:()=>{token=null;},login,call};
})();
