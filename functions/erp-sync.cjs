'use strict';
// One dedicated laptop per Firebase project. Every push must extend the
// existing journal; never overwrite a book or replay stock adjustments.
const {gzipSync,gunzipSync}=require('node:zlib');
const c=require('./core.cjs');
const erp=require('./erp.js');
const MAX_BYTES=3_000_000, CHUNK=480000, MAX_WEB=350;
const docData=s=>s.exists?s.data():null;
function canonical(v){
  if(Array.isArray(v))return v.map(canonical);
  if(v && typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  return v;
}
const same=(a,b)=>c.hash(canonical(a))===c.hash(canonical(b));
const assert=(ok,msg)=>{if(!ok)c.fail('failed-precondition',msg);};
function bridge(db,clock,writeBatch){
  const ref=(col,key)=>db.collection(col).doc(key);
  const root=ref('erp_private','head'), chunk=i=>ref('erp_private','part-'+i);
  return async function erpSync(auth,v){
    if(!c.admin(auth)||!auth.uid)c.fail('permission-denied','Verified admin required.');
    const read=v?.mode==='monitor', recall=v?.mode==='recall';
    c.requireOk(v && (read || recall || v.mode==='sync') && (read || (erp.uid(v.book)&&c.int(v.offset,0,100000)&&Array.isArray(v.events)&&v.events.length<=40)),'Invalid sync request.');
    return db.runTransaction(async tx=>{
      const head=docData(await tx.get(root));
      if(!head && read)return {empty:true};
      const book=head?.book||v.book;
      assert(read||v.book===book,'This project already belongs to another book.');
      const chunks=await Promise.all(Array.from({length:head?.count||0},(_,i)=>tx.get(chunk(i))));
      let log=[];
      if(head){
        const bytes=Buffer.concat(chunks.map(s=>Buffer.from(s.data().bytes)));
        log=JSON.parse(gunzipSync(bytes,{maxOutputLength:MAX_BYTES}).toString('utf8'));
        assert(log.length===head.seq,'Incomplete server journal.');
      }
      const s=erp.replay(log), before=log.length;
      const changed=new Set();
      let recalled=false;
      if(!read){
        assert(v.offset<=before && (v.offset===0||v.previous===log[v.offset-1].id),'Sync conflict. Inspect this laptop and backup.');
        if(recall)assert(v.events.length===1 && v.offset<=before,'Sync first.');
        for(const [index,e] of v.events.entries()){
          if(v.offset+index<before){
            assert(same(log[v.offset+index],e),'Journal conflict. Do not overwrite this book.');
            continue;
          }
          assert(e && e.at<=clock()+5*60*1000 && (e.kind==='recall')===recall,'Clock or stock recall invalid.');
          try{erp.apply(s,e);}catch(err){c.fail('invalid-argument',err.message);}
          log.push(e);
          if(e.kind==='release'||e.kind==='recall')changed.add(e.lot);
          if(e.kind==='recall')recalled=true;
          if(e.kind==='item')for(const l of Object.values(s.lots))if(l.allocated&&l.sku===e.item.sku.toUpperCase().trim())changed.add(l.id);
        }
      }
      const lotIds=Array.from(new Set([...Object.keys(s.lots).filter(id=>s.lots[id].allocated),...changed]));
      assert(lotIds.length<=MAX_WEB && changed.size<=120,'Pilot capacity reached. Reduce active online batches.');
      const refs=lotIds.map(k=>ref('inventory_batches','erp_'+k));
      const online=await Promise.all(refs.map(r=>tx.get(r)));
      const web={};
      for(let i=0;i<lotIds.length;i++){
        const lot=s.lots[lotIds[i]], item=s.items[lot.sku], old=docData(online[i]);
        assert(!old||old.erpBook===book,'Online stock identity mismatch.');
        const held=old?.held||0,sold=old?.sold||0;
        // All released packs must be in exactly one of these three buckets.
        const stock=lot.allocated/item.size-held-sold;
        assert(c.int(stock,0,1000000),'Packs already reserved or sold online. Refresh availability.');
        assert(!lot.allocated||item.retail<=lot.mrp&&item.wholesale<=lot.mrp,'Selling price exceeds web batch MRP.');
        web[lot.id]={stock,held,sold,revenue:old?.revenue||0};
        if(!changed.has(lot.id))continue;
        const b={...web[lot.id],erpBook:book,version:(old?.version||0)+1,updatedAt:clock(),
          name:item.name,sku:item.sku,company:item.company,batch:lot.batch,expiry:lot.expiry,
          pack:item.pack+' × '+item.size,category:item.rx?'prescription':'otc',rx:item.rx,
          hsn:item.hsn,gstBps:item.gst,mrpPaise:lot.mrp,retailPaise:item.retail,wholesalePaise:item.wholesale,
          purchasePaise:item.buy,barcode:item.barcode};
        writeBatch(tx,'erp_'+lot.id,b);
      }
      if(!read && (before!==log.length||!head)){
        assert(log.length<=100000,'Journal capacity reached.');
        const raw=Buffer.from(JSON.stringify(log));
        assert(raw.length<=MAX_BYTES,'Pilot book size exceeded. Keep the local backup.');
        const bytes=gzipSync(raw),count=Math.ceil(bytes.length/CHUNK);
        tx.set(root,{book,count,seq:log.length,savedAt:clock(),by:auth.uid});
        for(let i=0;i<count;i++)tx.set(chunk(i),{bytes:bytes.subarray(i*CHUNK,(i+1)*CHUNK)});
        for(let i=count;i<(head?.count||0);i++)tx.delete(chunk(i));
      }
      const from=read?0:v.offset;
      return {book,offset:from,events:log.slice(from),size:log.length,web,recalled,asOf:clock()};
    });
  };
}
module.exports={bridge};
