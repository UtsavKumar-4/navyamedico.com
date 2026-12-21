'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../shop-stock.js');
const item={id:'x',name:'Sample A',batch:'T',pack:'Strip of 10',expiry:'2030-05',stock:300,exactPrice:true,mrp:50,discount:0};
const order={status:'Placed',userId:'a',store:'wholesale',items:[{productId:'x',name:item.name,pack:item.pack,qty:200,price:10}],total:2000};
const pair=()=>S.projections([],[],item,'catalog',1000);
const move=(o,target,docs)=>S.adjust(o,target,docs.catalog,docs.wholesale_catalog,'2026-12');
test('one linked batch, two rates, and no wholesale metadata in the retail write',()=>{
 const {catalog,wholesale_catalog:trade}=pair();
 assert.deepEqual(catalog,[item]);assert.equal(S.price(catalog[0]),50);
 assert.equal(S.price(trade[0]),10);assert.equal(trade[0].linkedRetail,true);
 const changed=S.projections(catalog,trade,{...item,stock:55},'catalog',975);
 assert.equal(S.price(changed.wholesale_catalog[0]),9.75);
 assert.equal(changed.wholesale_catalog[0].stock,55);assert.equal(changed.catalog[0].sellPaise,undefined);
 assert.deepEqual(S.projections(catalog,trade,item,'catalog',null).wholesale_catalog,[]);
 assert.throws(()=>S.projections(catalog,trade,trade[0],'wholesale_catalog',null),/retail/);
 assert.throws(()=>S.projections(catalog,trade,item,'catalog',5001),/MRP/);
});
test('200-unit wholesale order, simultaneous retail stock checks, no duplicate deduction or cancellation',()=>{
 const original=pair(),confirmed=move(order,'Confirmed',original);
 assert.equal(confirmed.changes.catalog[0].stock,100);assert.equal(confirmed.changes.wholesale_catalog[0].stock,100);
 const paid={...order,...confirmed.patch};
 assert.equal(move(paid,'Confirmed',confirmed.changes).patch,null);
 assert.throws(()=>move(order,'Confirmed',confirmed.changes),/Insufficient/);
 const retail={...order,store:'retail',items:[{...order.items[0],qty:10,price:50}],total:500};
 const sold=move(retail,'Confirmed',confirmed.changes);
 assert.equal(sold.changes.wholesale_catalog[0].stock,90);
 const cancelled=move(paid,'Cancelled',sold.changes);
 assert.equal(cancelled.changes.catalog[0].stock,290);assert.equal(cancelled.changes.wholesale_catalog[0].stock,290);
 assert.equal(move({...paid,...cancelled.patch},'Cancelled',cancelled.changes).patch,null);
 assert.equal(original.catalog[0].stock,300);
});
test('blocks wrong prices, stale totals, duplicates, mismatched linked stock, expiry and invalid transitions',()=>{
 const docs=pair();
 for(const patch of [{total:1},{items:[...order.items,...order.items]},{items:[{...order.items[0],price:40}]},{items:[{...order.items[0],qty:-1}]}])
  assert.throws(()=>move({...order,...patch},'Confirmed',docs));
 assert.throws(()=>move(order,'Delivered',docs));
 assert.throws(()=>move({...order,status:'Delivered'},'Cancelled',docs));
 assert.throws(()=>S.adjust(order,'Confirmed',docs.catalog,docs.wholesale_catalog,'2031-01'),/expired/);
 assert.throws(()=>move(order,'Confirmed',{...docs,catalog:[{...item,stock:99}]}),/mismatch/);
 assert.equal(docs.catalog[0].stock,300);
});
test('unlinked inventory and pre-cutover cancellations stay separate',()=>{
 const docs=pair();
 docs.wholesale_catalog[0].linkedRetail=false;
 assert.equal(move(order,'Confirmed',docs).changes.catalog,undefined);
 assert.deepEqual(move({...order,status:'Confirmed'},'Cancelled',docs).changes,{});
 assert.equal(S.price({...item,exactPrice:false,mrp:19.5}),19.5);
 assert.equal(S.price({...item,mrp:19.5}),19.5);
});

test('expiry uses month end at midnight in India, including leap years and 60-day boundary',()=>{
  assert.equal(S.expiryDays('2028-02',Date.parse('2028-02-29T18:29:59Z')),0);
  assert.equal(S.expiryDays('2028-02',Date.parse('2028-02-29T18:30:00Z')),-1);
  assert.equal(S.expiryDays('2026-12',Date.parse('2026-11-01T00:00:00+05:30')),60);
  assert.equal(S.expiryDays('2026-13'),Infinity);
  assert.equal(S.expiryDays(''),Infinity);
});
test('patient prescription applies to marked retail products and never propagates to bulk flags',()=>{
  assert(S.needsRx({category:'prescription',rx:false}));
  assert(S.needsRx({category:'otc',rx:true}));
  assert(!S.needsRx({category:'otc',rx:false}));
  const p={...item,category:'prescription',rx:true};
  const pair=S.projections([],[],p,'catalog',1200);
  assert.equal(pair.catalog[0].rx,true);
  assert.equal(pair.wholesale_catalog[0].rx,false);
  assert.equal(S.projections([],[],p,'wholesale_catalog').wholesale_catalog[0].rx,false);
});
