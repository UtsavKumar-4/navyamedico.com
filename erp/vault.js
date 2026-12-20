'use strict';
// AES-GCM authenticates the complete book, including the unsent queue.
// Bind each save to the preceding IDB revision so two tabs cannot oversell.
const Vault=(()=>{
  const C=globalThis.crypto;
  const random=n=>C.getRandomValues(new Uint8Array(n));
  const id=()=>Array.from(random(16),n=>n.toString(16).padStart(2,'0')).join('');
  const utf8=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true});
  const encode=b=>{
    let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));
    return btoa(s);
  };
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const aad=utf8.encode('Navya Medico / counter / v1');
  async function derive(password,salt=encode(random(16))){
    if(!C?.subtle)throw Error('Open on this laptop in a current browser or use HTTPS.');
    if(password.length<12)throw Error('Use a passphrase of 12 or more characters.');
    if(bytes(salt).length!==16)throw Error('Invalid backup salt.');
    const material=await C.subtle.importKey('raw',utf8.encode(password),'PBKDF2',false,['deriveKey']);
    const key=await C.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:bytes(salt),iterations:600000},
      material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    return {key,salt};
  }
  async function seal(keys,book){
    const iv=random(12),data=utf8.encode(JSON.stringify(book));
    const cipher=await C.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},keys.key,data);
    return {v:1,rev:id(),salt:keys.salt,iv:encode(iv),data:encode(new Uint8Array(cipher))};
  }
  async function open(record,password){
    if(record.v!==1||record.data.length>32000000||bytes(record.iv).length!==12)throw Error('Invalid or unsupported backup.');
    const keys=await derive(password,record.salt);
    try{
      const data=await C.subtle.decrypt({name:'AES-GCM',iv:bytes(record.iv),additionalData:aad},keys.key,bytes(record.data));
      return {keys,book:JSON.parse(decode.decode(data))};
    }catch{throw Error('Wrong passphrase or damaged backup.');}
  }
  async function database(){
    return new Promise((resolve,reject)=>{
      const q=indexedDB.open('navya-erp-private-v1',1);
      q.onupgradeneeded=()=>q.result.createObjectStore('vault');
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
    });
  }
  async function access(record=null,expected=null){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const t=db.transaction('vault',record?'readwrite':'readonly');
      const table=t.objectStore('vault'),read=table.get('current');
      let conflict=false;
      read.onsuccess=()=>{
        if(!record)return;
        const old=read.result;
        if((old?.rev||null)!==expected){conflict=true;t.abort();return;}
        if(old)table.put(old,'previous');
        table.put(record,'current');
      };
      t.oncomplete=()=>{db.close();resolve(record||read.result);};
      t.onabort=()=>{db.close();reject(Error(conflict?'Another tab saved. Lock and reopen before continuing.':'Storage error. No changes saved.'));};
    });
  }
  async function previous(){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('vault'),q=tx.objectStore('vault').get('previous');
      tx.oncomplete=()=>{db.close();resolve(q.result);};tx.onabort=()=>{db.close();reject(tx.error);};
    });
  }
  return {derive,id,seal,open,access,previous};
})();
if(typeof module!=='undefined')module.exports=Vault;
