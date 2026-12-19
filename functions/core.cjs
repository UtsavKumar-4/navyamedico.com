'use strict';
const {createHash}=require('node:crypto');
const ADMIN='navyamedico2020@gmail.com';
class DomainError extends Error {constructor(code,message){super(message);this.code=code;}}
const fail=(code,message)=>{throw new DomainError(code,message)};
const requireOk=(condition,message)=>{if(!condition)fail('invalid-argument',message)};
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const str=(v,max,required=true)=>typeof v==='string'&&v.length<=max&&(!required||v.trim().length>0);
const idOk=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const orderIdOk=id=>typeof id==='string'&&/^NM[A-Za-z0-9]{20}$/.test(id);
const requestIdOk=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{20,100}$/.test(id);
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const admin=auth=>auth?.token?.admin===true&&auth.token.email_verified===true&&auth.token.email===ADMIN;
// Format explicitly, independent of locale ordering.
function monthAt(now){const parts=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit'}).formatToParts(new Date(now));return parts.find(p=>p.type==='year').value+'-'+parts.find(p=>p.type==='month').value}
const expiryOk=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const active=(batch,now)=>batch&&batch.stock>0&&expiryOk(batch.expiry)&&batch.expiry>=monthAt(now);
function prices(v){
 requireOk(int(v.mrpPaise,1,100000000)&&int(v.retailPaise,1,v.mrpPaise)&&int(v.wholesalePaise,1,v.mrpPaise)&&int(v.purchasePaise,0,100000000),'Invalid prices: selling prices may not exceed MRP.');
 return {mrpPaise:v.mrpPaise,retailPaise:v.retailPaise,wholesalePaise:v.wholesalePaise,purchasePaise:v.purchasePaise};
}
function receiptInput(v,now){
 requireOk(v&&requestIdOk(v.requestId)&&str(v.sku,100)&&str(v.name,240)&&str(v.batch,100)&&str(v.pack,120)&&str(v.supplier,160)&&str(v.purchaseRef,100,false)&&str(v.company,160,false)&&str(v.barcode,80,false)&&str(v.hsn,12,false),'Missing or invalid stock receipt details.');
 requireOk(expiryOk(v.expiry)&&v.expiry>=monthAt(now)&&int(v.quantity,1,1000000)&&int(v.gstBps,0,2800)&&['otc','prescription','ayurvedic','surgical','baby'].includes(v.category),'Invalid quantity, expiry, category or GST rate.');
 const clean=k=>v[k].trim();
 const batch={sku:clean('sku'),name:clean('name'),batch:clean('batch'),pack:clean('pack'),company:clean('company'),barcode:clean('barcode'),hsn:clean('hsn'),expiry:v.expiry,category:v.category,rx:v.rx===true||v.category==='prescription',gstBps:v.gstBps,...prices(v)};
 return {requestId:v.requestId,id:hash([batch.sku,batch.batch,batch.expiry,batch.pack]).slice(0,40),batch,supplier:clean('supplier'),purchaseRef:clean('purchaseRef'),quantity:v.quantity};
}
function projection(id,b,store){
 // Explicit field allowlist: neither retail nor wholesale projections contain purchase/other channel rates.
 const unit=store==='retail'?b.retailPaise:b.wholesalePaise;
 return {id,name:b.name,company:b.company,category:b.category,pack:b.pack,mrp:b.mrpPaise/100,pricePaise:unit,discount:0,stock:b.stock,expiry:b.expiry,rx:b.rx===true};
}
function linesInput(lines,max=30){
 requireOk(Array.isArray(lines)&&lines.length>0&&lines.length<=max,'Invalid number of items.');
 const ids=new Set();
 return lines.map(l=>{requireOk(l&&idOk(l.productId)&&int(l.qty,1,10000)&&int(l.expectedPricePaise,1,100000000)&&!ids.has(l.productId),'Invalid or duplicate item.');ids.add(l.productId);return {productId:l.productId,qty:l.qty,expectedPricePaise:l.expectedPricePaise};});
}
function buildSale(lines,batches,store,now){
 let totalPaise=0,taxPaise=0;
 const items=lines.map((line,i)=>{
  const b=batches[i];if(!active(b,now)||!int(b.stock,line.qty,1000000))fail('failed-precondition','Stock unavailable or expired.');
  const pricePaise=store==='retail'?b.retailPaise:b.wholesalePaise;
  if(line.expectedPricePaise!==pricePaise)fail('failed-precondition','Rate changed. Refresh your cart.');
  const gross=pricePaise*line.qty;requireOk(int(gross,1,1000000000),'Line amount too large.');
  const tax=Math.round(gross*b.gstBps/(10000+b.gstBps));totalPaise+=gross;taxPaise+=tax;
  return {productId:line.productId,name:b.name,pack:b.pack,qty:line.qty,price:pricePaise/100,pricePaise,grossPaise:gross,taxPaise:tax,taxablePaise:gross-tax,gstBps:b.gstBps,batch:b.batch,expiry:b.expiry,hsn:b.hsn,rx:b.rx===true};
 });
 requireOk(int(totalPaise,1,1000000000),'Total too large.');
 return {items,totalPaise,taxPaise,taxablePaise:totalPaise-taxPaise,total:totalPaise/100};
}
function transition(from,to){return ({Placed:['Confirmed','Cancelled'],Confirmed:['Packed','Cancelled'],Packed:['Out for Delivery','Delivered','Cancelled'],'Out for Delivery':['Delivered','Cancelled'],Delivered:[],Cancelled:[]}[from]||[]).includes(to);}
module.exports={DomainError,fail,requireOk,int,str,idOk,orderIdOk,requestIdOk,hash,admin,monthAt,active,prices,receiptInput,projection,linesInput,buildSale,transition};
