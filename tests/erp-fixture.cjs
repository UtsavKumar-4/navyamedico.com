'use strict';
const E=require('../functions/erp.js');
const at=Date.parse('2026-12-20T05:00:00Z');
const id=n=>String(n).padStart(32,'0');
const admin={uid:'admin',token:{admin:true,email_verified:true,email:'navyamedico2020@gmail.com'}};
const user={uid:'customer',token:{email:'shop@example.org',email_verified:true}};
const party=(id,kind,tier)=>({id,name:'Example '+id,kind,tier,phone:'',gstin:'',address:''});
const item={sku:'NM01',name:'Sample A',pack:'Strip',size:10,box:10,buy:800,retail:5000,wholesale:1000,special:900,mrp:5000,
  rack:'A',company:'Demo',hsn:'',barcode:'11',gst:0,min:5,max:200,disc:0,threshold:0,volume:0,deal:10,free:2,
  channel:'wholesale',schemeBatch:'',until:'',rx:false};
const purchaseLine={sku:item.sku,unit:'pack',batch:'X1',expiry:'2027-06',mrp:5000,qty:100,rate:800,free:20,discount:500};
const payment={method:'Cash',paid:0,confirmed:false};
const purchase={kind:'purchase',party:'S',lines:[purchaseLine],ref:'S-01',expected:76000,...payment};
const event=(n,data)=>({id:id(n),at,...data});
const lot=id(5)+'_0';
const log=[
 event(1,{kind:'item',item}),
 event(2,{kind:'party',party:party('S','supplier','retail')}),
 event(3,{kind:'party',party:party('C','customer','wholesale')}),
 event(4,{kind:'party',party:party('D','customer','special')}),
 event(5,purchase)
];
const release=event(6,{kind:'release',lot,packs:20});
const sale={kind:'sale',party:'C',tier:'wholesale',lines:[{lot,unit:'pack',qty:10,discount:null}],expected:10000,...payment};
const sync=(events=[...log,release],offset=0,previous='')=>({mode:'sync',book:id(1234),events,offset,previous});
const webOrder={id:'NM00000000000000000001',store:'retail',name:'Customer',phone:'9999999999',address:'Example Road',payMethod:'cod',
 items:[{productId:'erp_'+lot,qty:10,expectedPricePaise:5000}]};
module.exports={E,at,id,admin,user,item,purchaseLine,purchase,payment,event,lot,log,release,sale,sync,webOrder};
