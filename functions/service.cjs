'use strict';
const c=require('./core.cjs');
const {orderPDF}=require('./order-pdf.cjs');
const {bridge}=require('./erp-sync.cjs');
function service(db,clock=()=>Date.now()){
 const ref=(collection,id)=>db.collection(collection).doc(id);
 const data=s=>s.exists?s.data():null;
 const requireUser=auth=>{if(!auth?.uid)c.fail('unauthenticated','Sign in first.');return auth.uid};
 const requireAdmin=auth=>{requireUser(auth);if(!c.admin(auth))c.fail('permission-denied','Verified admin access required.')};
 function writeBatch(tx,id,b){tx.set(ref('inventory_batches',id),b);tx.set(ref('retail_products',id),c.projection(id,b,'retail'));tx.set(ref('wholesale_products',id),c.projection(id,b,'wholesale'));}
 function repeat(existing,uid,digest){if(!existing)return null;if(existing.userId!==uid||existing.digest!==digest)c.fail('already-exists','Request ID already used.');return existing.result;}
 async function receiveStock(auth,input){
  requireAdmin(auth);const r=c.receiptInput(input,clock()),digest=c.hash(r),rr=ref('stock_receipts',r.requestId),br=ref('inventory_batches',r.id);
  return db.runTransaction(async tx=>{
   const [oldReceipt,oldBatch]=await Promise.all([tx.get(rr),tx.get(br)]);
   const replay=repeat(data(oldReceipt),auth.uid,digest);if(replay)return replay;
   const old=data(oldBatch);
   // Same batch receipt increases stock; pricing or product identity changes require separate action.
   if(old){for(const [key,val] of Object.entries(r.batch))if(old[key]!==val)c.fail('failed-precondition','Existing batch details or rates differ. Review existing batch before receiving.');}
   const stock=(old?.stock||0)+r.quantity;c.requireOk(c.int(stock,1,1000000),'Stock limit exceeded.');
   const batch={...r.batch,stock,version:(old?.version||0)+1,updatedAt:clock()};
   const result={id:r.id,stock};
   writeBatch(tx,r.id,batch);tx.create(rr,{userId:auth.uid,digest,result,supplier:r.supplier,purchaseRef:r.purchaseRef,quantity:r.quantity,unitPurchasePaise:r.batch.purchasePaise,receivedAt:clock(),batchId:r.id});
   return result;
  });
 }
 async function updatePrices(auth,input){
  requireAdmin(auth);c.requireOk(input&&c.idOk(input.id)&&c.int(input.version,1,1000000000),'Invalid batch version.');
  const prices=c.prices(input);
  return db.runTransaction(async tx=>{
   const b=data(await tx.get(ref('inventory_batches',input.id)));
   if(!b||b.version!==input.version)c.fail('failed-precondition','Batch changed. Refresh and retry.');
   if(b.erpBook)c.fail("failed-precondition","Edit the item on the ERP laptop.");
   const next={...b,...prices,version:b.version+1,updatedAt:clock()};
   writeBatch(tx,input.id,next);return {id:input.id,version:next.version};
  });
 }
 async function sale(auth,input,online){
  const uid=requireUser(auth);if(!online)requireAdmin(auth);
  c.requireOk(input&&['retail','wholesale'].includes(input.store)&&(online?c.orderIdOk(input.id):c.requestIdOk(input.id)),'Invalid sale ID or channel.');
  const lines=c.linesInput(input.items,30);
  if(online)c.requireOk(lines.every(x=>x.qty<=(input.store==='wholesale'?1000:50)),'Maximum quantity exceeded.');
  const name=typeof input.name==='string'?input.name.trim():'',phone=typeof input.phone==='string'?input.phone.trim():'',address=typeof input.address==='string'?input.address.trim():'';
  c.requireOk(c.str(name,120,online)&&c.str(phone,30,false)&&c.str(address,1000,online)&&(!phone||/^\+?[0-9]{7,15}$/.test(phone))&&(!online||!!phone),'Invalid customer details.');
  const method=input.payMethod;c.requireOk((online?['cod']:['cash','upi','card','credit']).includes(method),'Unsupported payment method.');
  if(!online&&method==='credit')c.requireOk(!!name&&!!phone,'Credit requires customer name and phone.');
  if(!online&&method!=='credit')c.requireOk(input.paymentReceived===true,'Confirm actual receipt of payment before saving.');
  const payload={id:input.id,store:input.store,lines,name,phone,address,payMethod:method,rxReviewed:!online&&input.rxReviewed===true};
  const digest=c.hash(payload), target=ref(online?'orders':'pos_invoices',input.id), idem=ref(online?'order_requests':'pos_requests',input.id);
  return db.runTransaction(async tx=>{
   const reads=[tx.get(idem),tx.get(target),...lines.map(l=>tx.get(ref('inventory_batches',l.productId)))];
   if(input.store==='wholesale'&&online)reads.push(tx.get(ref('wholesale_access',uid)));
   const snapshots=await Promise.all(reads),prior=data(snapshots[0]);
   const replay=repeat(prior,uid,digest);if(replay)return replay;
   if(snapshots[1].exists)c.fail('already-exists','Sale ID already exists.');
   let cursor=2+lines.length;
   if(online&&input.store==='wholesale'){
    const access=data(snapshots[cursor++]);if(auth.token?.email_verified!==true||!access||access.approved!==true||access.email!==auth.token.email)c.fail('permission-denied','Wholesale approval required.');
   }
   const batches=snapshots.slice(2,2+lines.length).map(data),quote=c.buildSale(lines,batches,input.store,clock());
   if(!online&&batches.some(b=>b.erpBook))c.fail('failed-precondition','Use ERP counter stock for these items.');
   if(online&&quote.totalPaise<(input.store==='retail'?50000:200000))c.fail('failed-precondition','Minimum order not met.');
   if(!online&&quote.items.some(i=>i.rx)&&!payload.rxReviewed)c.fail('failed-precondition','Prescription verification required.');
   const record={id:input.id,userId:uid,store:input.store,name:name||'Walk-in customer',phone,address,createdAt:clock(),...quote,payMethod:method,
    status:online?'Placed':'Completed',paymentStatus:online?(method==='upi'?'Pending online payment':'Cash on Delivery'):(method==='credit'?'Due':'Staff confirmed receipt'),stockReserved:online,source:online?'online':'pos'};
   // Results are only returned to the submitting account. No private purchase or other-channel pricing in sale rows.
   const result=online?{id:record.id,total:record.total,totalPaise:record.totalPaise}:record;
   lines.forEach((l,i)=>writeBatch(tx,l.productId,{...batches[i],stock:batches[i].stock-l.qty,...(batches[i].erpBook?{held:(batches[i].held||0)+l.qty}:{}),version:batches[i].version+1,updatedAt:clock()}));
   tx.create(target,record);tx.create(idem,{userId:uid,digest,result});return result;
  });
 }
 async function changeOrderStatus(auth,input){
  requireAdmin(auth);c.requireOk(input&&c.orderIdOk(input.id)&&typeof input.status==='string','Invalid order status request.');
  return db.runTransaction(async tx=>{
   const or=ref('orders',input.id),o=data(await tx.get(or));if(!o)c.fail('not-found','Order not found.');
   if(o.status===input.status)return {status:o.status};
   if(!c.transition(o.status,input.status))c.fail('failed-precondition','Invalid order status transition.');
   if(input.status==='Confirmed'&&input.reviewed!==true)c.fail('failed-precondition','Review medicines, prices, prescription and payment first.');
   const patch={}, now=clock();
   if(input.status==='Confirmed'||input.status==='Cancelled'&&o.stockReserved===true){
     const confirming=input.status==='Confirmed';
     if(!o.stockReserved||o.source!=='online')c.fail('failed-precondition','This order needs manual reconciliation.');
     const lines=o.items,snapshots=await Promise.all(lines.map(l=>tx.get(ref('inventory_batches',l.productId))));
     if(confirming){
       const counter=ref('invoice_sequences','web');
       const n=(data(await tx.get(counter))?.last||0)+1;
       const invoice={number:'WEB-'+String(n).padStart(9,'0'),at:now};
       const pdf=orderPDF(o,invoice);
       patch.invoice=invoice;
       tx.set(counter,{last:n});
       tx.create(ref('online_invoices',o.id),{...invoice,userId:o.userId,pdf,voided:false});
     }else if(o.invoice){
       patch.invoice={...o.invoice,voided:true};
       tx.update(ref('online_invoices',o.id),{voided:true});
     }
     lines.forEach((l,i)=>{
       const b=data(snapshots[i]);
       if(!b||!c.int(b.stock+(confirming?0:l.qty),0,1000000))c.fail('failed-precondition','Stock reconciliation required.');
       if(confirming&&(b.expiry<c.monthAt(now)||b.expiry!==l.expiry || b.batch!==l.batch))
         c.fail('failed-precondition','Batch changed or expired before confirmation.');
       if(!confirming)b.stock+=l.qty;
       if(b.erpBook){
         if(confirming||!o.invoice)b.held-=l.qty;
         if(confirming||o.invoice){
           const sign=confirming?1:-1;
           b.sold+=sign*l.qty;b.revenue+=sign*l.grossPaise;
         }
         if(![b.held,b.sold,b.revenue].every(n=>Number.isSafeInteger(n)&&n>=0))
           c.fail('failed-precondition','Web allocation mismatch.');
       }
       if(!confirming||b.erpBook)writeBatch(tx,l.productId,{...b,version:b.version+1,updatedAt:now});
     });
   }
   tx.update(or,{...patch,status:input.status,stockReserved:input.status==='Cancelled'||input.status==='Delivered'?false:o.stockReserved===true,updatedAt:clock()});return {status:input.status};
  });
 }
 return {erpSync:bridge(db,clock,writeBatch),receiveStock,updatePrices,placeOnlineOrder:(a,v)=>sale(a,v,true),createPosInvoice:(a,v)=>sale(a,v,false),changeOrderStatus};
}
module.exports={service};
