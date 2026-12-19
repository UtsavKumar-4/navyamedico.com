'use strict';
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {initializeApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {DomainError}=require('./core.cjs');
const {service}=require('./service.cjs');
initializeApp();
const api=service(getFirestore());
const opts={region:'asia-south1',maxInstances:2,timeoutSeconds:45};
for(const name of Object.keys(api))exports[name]=onCall(opts,async request=>{
 try{return await api[name](request.auth,request.data);}
 catch(err){if(err instanceof DomainError)throw new HttpsError(err.code,err.message);console.error('Operation failed',name,err.code||'internal');throw new HttpsError('internal','Operation not completed. Retry the same request ID or contact the store.');}
});
