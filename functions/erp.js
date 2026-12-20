/* Shared between the offline counter and the authenticated sync service.
   Post immutable events in sequence. Money = paise, percentages = basis
   points, stock = smallest units. Prices are inclusive, per selling pack. */
'use strict';
const Navya = (() => {
  function check(ok, why) { if (!ok) throw new Error(why); }
  const positive = (n, max=1000000) => Number.isSafeInteger(n) && n > 0 && n <= max;
  const whole = (n, max=1000000) => n === 0 || positive(n,max);
  const money = n => whole(n,1000000000000);
  const pct = n => whole(n,10000);
  const string = (s, max=100) => typeof s==='string' && s.length<=max && !/[\u0000-\u001F]/.test(s);
  function required(s, label='Name', max=100) {
    check(string(s,max) && s.trim(),label+' is required (max '+max+' characters).');
    return s.trim();
  }
  function code(s) {
    const k=required(s,'Code',48).toUpperCase();
    check(/^[A-Z0-9][A-Z0-9_.-]*$/.test(k),'Use letters, digits, dots, hyphens or underscores in codes.');
    return k;
  }
  const day = t => new Date(t+19800000).toISOString().slice(0,10);
  const month = t => day(t).slice(0,7);
  const uid = s => typeof s==='string' && /^[0-9a-f]{32}$/.test(s);
  const copy = v => JSON.parse(JSON.stringify(v));
  function roundPart(total,count,den) {
    check(money(total) && whole(count,1e12) && positive(den,1e12),'Invalid amount or quantity.');
    const c=BigInt(den);
    const x=Number((BigInt(total)*BigInt(count)+c/2n)/c);
    check(money(x),'Amount exceeds the supported range.');
    return x;
  }
  const taxPart=(amt,bps)=>roundPart(amt,bps,10000+bps);
  function empty(){
    return {items:{},parties:{},lots:{},bills:{},docs:[],journal:[],seq:0,numbers:{},lastAt:0,ids:{},refs:{}};
  }
  function setItem(s,e) {
    const p=e.item, sku=code(p.sku),name=required(p.name,'Item'), old=s.items[sku];
    const {size,box,mrp,buy,retail,wholesale,special,gst,min,max,disc,threshold,volume,deal,free}=p;
    check([p.rack,p.company,p.hsn,p.barcode,p.until,p.schemeBatch].every(x=>string(x)),'Invalid item details.');
    check(positive(size,10000)&&positive(box,1000)&&['Strip','Bottle','Pack','Piece'].includes(p.pack),'Check unit conversion.');
    if(old && Object.values(s.lots).some(l=>l.sku===sku)) {
      check(!old.rx||p.rx===true,'Prescription flag cannot be removed for stocked items.');
      check(!Object.values(s.lots).some(l=>l.sku===sku && l.allocated && (retail>l.mrp||wholesale>l.mrp)),'Rate above allocated batch MRP.');
      check(old.size===size && old.box===box && old.pack===p.pack,'Create a different SKU for a changed pack size.');
    }
    check(!p.barcode || !Object.values(s.items).some(i=>i.sku!==sku && i.barcode===p.barcode),'Barcode already belongs to another item.');
    check(positive(mrp,1e8)&&whole(buy,1e8)&&positive(retail,mrp)&&positive(wholesale,mrp)&&whole(special,mrp),'Check rates. Selling rate must be positive and within MRP.');
    check(whole(gst,2800)&&pct(disc)&&pct(volume)&&whole(threshold)&&whole(min)&&whole(max)&&(!max||max>=min),'Check tax, discounts and stock limits.');
    check(whole(deal)&&whole(free)&&!!deal===!!free && ['all','wholesale','retail'].includes(p.channel),'Enter both deal and free quantities or leave both zero.');
    check(!p.until || /^\d{4}-\d{2}-\d{2}$/.test(p.until),'Invalid scheme end date.');
    s.items[sku]={sku,name,pack:p.pack,size,box,mrp,buy,retail,wholesale,special,gst,min,max,
      disc,threshold,volume,deal,free,channel:p.channel,until:p.until,schemeBatch:p.schemeBatch.toUpperCase(),
      rack:p.rack,company:p.company,hsn:p.hsn,barcode:p.barcode,rx:p.rx===true};
  }
  function setParty(s,e){
    const p=e.party,id=code(p.id),name=required(p.name,'Party name');
    check(['supplier','customer'].includes(p.kind)&&['retail','wholesale','special'].includes(p.tier),'Choose party type and rate.');
    check(!s.parties[id]||s.parties[id].kind===p.kind,'A party cannot switch ledger type.');
    check(string(p.phone,20)&&string(p.address,250)&&string(p.gstin,20),'Check phone, address or GSTIN.');
    s.parties[id]={id,name,kind:p.kind,tier:p.tier,phone:p.phone,address:p.address,gstin:p.gstin,hold:p.hold===true};
  }
  function factor(item,unit){
    check(['box','pack','loose'].includes(unit),'Choose a valid billing unit.');
    return unit==='box'?item.size*item.box:unit==='pack'?item.size:1;
  }
  function physical(item,unit,count) {
    const qty=count*factor(item,unit);
    check(positive(count) && positive(qty,1e8),'Enter a positive whole quantity within range.');
    return qty;
  }
  // Prorate totals, not rounded per-tablet amounts. Returns use cumulative
  // shares so returning every part exactly recovers the original paise.
  function line(s,row,kind,tier,at){
    const purchase=kind==='purchase';
    const lot=purchase?null:s.lots[row.lot];
    if(!purchase)check(Object.hasOwn(s.lots,row.lot)&&lot,'Choose a batch first.');
    const item=s.items[purchase?code(row.sku):lot.sku];
    check(item,'Choose an item.');
    const batch=purchase?required(row.batch,'Batch',50).toUpperCase():lot.batch;
    const expiry=purchase?row.expiry:lot.expiry;
    check(/^\d{4}-(0[1-9]|1[0-2])$/.test(expiry)&&expiry>=month(at),'Missing or expired batch.');
    const {sku,size,pack,box,name,gst,hsn,rx}=item;
    const {unit,qty}=row, units=physical(item,unit,qty);
    let free,rate,discount,mrp;
    if(purchase){
      ({free,rate,discount,mrp}=row);
      check(positive(mrp,1e8)&&whole(rate,1e8),'Check purchase rate and MRP.');
    }else{
      check(['retail','wholesale','special'].includes(tier),'Choose a price tier.');
      mrp=lot.mrp;rate=item[tier];
      check(positive(rate,mrp),'Rate missing or exceeds batch MRP. Check the item master.');
      const matches=(item.channel==='all'||item.channel===(tier==='retail'?'retail':'wholesale')) &&
        (!item.until||day(at)<=item.until) && (!item.schemeBatch||item.schemeBatch===batch);
      // Schemes are in packs. A free pack never becomes a free box.
      free=matches&&item.deal?Math.floor(units/(size*item.deal))*item.free:0;
      discount=item.threshold && units>=size*item.threshold ? item.volume : item.disc;
      if(row.discount!==null && row.discount!==undefined)discount=row.discount;
    }
    check(whole(free)&&pct(discount),'Check free quantity or discount.');
    const moved=units+free*size;
    check(positive(moved,1e8),'Quantity too large.');
    if(!purchase)check(lot.onHand>=moved,'Insufficient counter stock including free packs.');
    const before=roundPart(rate,units,size),amount=before-roundPart(before,discount,10000);
    check(purchase||amount>0,'Sale value must be positive.');
    return {sku,name,pack,size,box,hsn,gst,rx,batch,expiry,unit,qty,free,units,moved,rate,mrp,
      discount,before,amount,tax:taxPart(amount,gst),lot:lot?.id||''};
  }
  function nextNo(s,kind,at) {
    const d=day(at),y=+d.slice(0,4)-(+d.slice(5,7)<4?1:0);
    const prefix={purchase:'PUR',sale:'POS',saleReturn:'CN',purchaseReturn:'DN',receipt:'RC',payment:'PY',expense:'EX',scrap:'SC',release:'WEB',recall:'BACK',journal:'JV'}[kind]+String(y).slice(-2);
    s.numbers[prefix]=(s.numbers[prefix]||0)+1;
    return prefix+'-'+String(s.numbers[prefix]).padStart(6,'0');
  }
  function post(s,doc,rows){
    let balance=0;
    for(const [account,value] of rows){
      check(money(Math.abs(value)),'Invalid posting.');
      if(!value)continue;
      balance+=value;
      s.journal.push({id:doc.id,no:doc.no,at:doc.at,kind:doc.kind,party:doc.party,account,value});
    }
    check(!balance,'Unbalanced voucher.');
    s.docs.push(doc);s.bills[doc.id]=doc;
    return doc;
  }
  function consume(lot,n) {
    check(positive(n,1e8)&&lot.onHand>=n,'Insufficient stock.');
    const cost=roundPart(lot.value,n,lot.onHand);
    lot.onHand-=n;lot.value-=cost;
    return cost;
  }
  function checkParty(s,id,kind) {
    const p=s.parties[id];check(p && p.kind===kind,'Choose a '+kind+' ledger.');
    return p;
  }
  const bank=m=>m==='Cash'?'Cash':'Bank';
  function payCheck(e){
    check(['Cash','UPI','Card','Bank'].includes(e.method) && money(e.paid),'Check payment.');
    check(!e.paid||e.confirmed===true,'Confirm the actual payment first.');
  }
  function invoice(s,e,d) {
    const buy=e.kind==='purchase';
    check(Array.isArray(e.lines)&&e.lines.length&&e.lines.length<=100,'Add between 1 and 100 items.');
    const party=(buy||d.party)?checkParty(s,d.party,buy?'supplier':'customer'):null;
    check(!party?.hold,'This account is on hold.');
    if(buy){
      d.ref=required(e.ref,'Supplier invoice',64).toUpperCase();
      const key=d.party+':'+d.ref;
      check(!s.refs[key],'Supplier invoice already entered.');
      s.refs[key]=d.id;
    }else{
      check(!party?e.tier==='retail':party.tier===e.tier,'Select the correct customer ledger for this rate.');
      d.tier=e.tier;
    }
    const seen=new Set();
    d.lines=e.lines.map((row,i)=>{
      const l=line(s,row,e.kind,e.tier,e.at);
      const key=buy?l.sku+'|'+l.batch:l.lot;
      check(!seen.has(key),'Combine duplicate batches on one line.');seen.add(key);
      if(buy){
        l.lot=d.id+'_'+i;
        l.cost=l.amount-l.tax;
        s.lots[l.lot]={id:l.lot,sku:l.sku,batch:l.batch,expiry:l.expiry,mrp:l.mrp,ref:d.ref,at:e.at,
          source:d.id,supplier:d.party,onHand:l.moved,value:l.cost,scrap:0,scrapValue:0,allocated:0,allocatedCost:0};
      }else{
        check(!l.rx || e.reviewed===true,'Prescription review required.');
        l.cost=consume(s.lots[l.lot],l.moved);
      }
      l.returned=0;
      return l;
    });
    const sum=k=>d.lines.reduce((n,l)=>n+l[k],0);
    d.reviewed=e.reviewed===true;
    d.total=sum('amount');d.tax=sum('tax');d.cost=sum('cost');
    check(money(d.total)&&e.expected===d.total,'Total changed. Review bill.');
    payCheck(e);
    check(e.paid<=d.total,'Use an advance voucher for overpayment.');
    d.paid=e.paid;d.method=e.method;d.due=d.total-e.paid;
    check(!d.due||party,'Choose a customer for credit or part payment.');
    const cash=bank(e.method);
    return post(s,d,buy?[
      ['Inventory',d.total-d.tax],['Input tax',d.tax],[cash,-d.paid],['Payable',-d.due]
    ]:[[cash,d.paid],['Receivable',d.due],['Sales',d.tax-d.total],['Output tax',-d.tax],
       ['Cost of sales',d.cost],['Inventory',-d.cost]]);
  }
  function returns(s,e,d){
    const buy=e.kind==='purchaseReturn',doc=s.bills[e.origin];
    check(doc && doc.kind===(buy?'purchase':'sale'),'Select the original bill.');
    const l=whole(e.index,99)&&doc.lines[e.index],n=e.units;
    check(l && positive(n,1e8) && n<=l.moved-l.returned,'Return exceeds original quantity.');
    d.reason=required(e.reason,'Reason',180);
    d.origin=doc.no;d.party=doc.party;d.name=doc.name;
    const lot=s.lots[l.lot];
    const share=v=>roundPart(v,n+l.returned,l.moved)-roundPart(v,l.returned,l.moved);
    d.total=share(l.amount);d.tax=share(l.tax);d.cost=share(l.cost);
    d.units=n;d.sku=l.sku;d.batch=l.batch;d.lot=l.lot;
    d.scrap=!!e.scrap;
    const settled=Math.min(doc.due,d.total);
    doc.due-=settled;
    d.refund=d.total-settled;
    check(!d.refund||e.confirmed===true,'Confirm the cash refund for the paid portion.');
    l.returned+=n;
    if(buy){
      let cost;
      if(d.scrap){
        check(lot.scrap>=n,'Not enough units in quarantine.');
        cost=roundPart(lot.scrapValue,n,lot.scrap);
        lot.scrap-=n;lot.scrapValue-=cost;
      }else cost=consume(lot,n);
      d.cost=cost;
      return post(s,d,[['Payable',settled],['Cash',d.refund],['Input tax',-d.tax],
        [d.scrap?'Quarantine':'Inventory',-cost],['Purchase variance',cost+d.tax-d.total]]);
    }
    // Returns are never automatically made saleable.
    d.scrap=true;lot.scrap+=n;lot.scrapValue+=d.cost;
    return post(s,d,[['Sales',d.total-d.tax],['Output tax',d.tax],['Cash',-d.refund],
      ['Receivable',-settled],['Quarantine',d.cost],['Cost of sales',-d.cost]]);
  }
  function advance(s,id) {
    return s.journal.filter(j=>j.party===id && ['Customer advance','Supplier advance'].includes(j.account))
     .reduce((n,j)=>n+(j.account==='Customer advance'?-j.value:j.value),0);
  }
  function voucher(s,e,d) {
    const incoming=e.kind==='receipt';
    checkParty(s,d.party,incoming?'customer':'supplier');
    payCheck(e);
    check(money(e.use)&&e.use<=advance(s,d.party)&&money(e.paid+e.use)&&e.paid+e.use>0,'Check amount and available advance.');
    let left=e.paid+e.use;
    d.allocations=[];
    const open=s.docs.filter(b=>b.party===d.party && b.kind===(incoming?'sale':'purchase') && b.due>0);
    if(e.bill)check(open.some(b=>b.id===e.bill),'Bill already closed or party mismatch.');
    for(const b of open){
      if(e.bill&&e.bill!==b.id)continue;
      const amount=Math.min(left,b.due);b.due-=amount;left-=amount;
      d.allocations.push({no:b.no,amount});if(!left)break;
    }
    check(left<=e.paid,'Unapplied advance exceeds the bill balance.');
    d.paid=e.paid;d.use=e.use;d.advance=left;d.total=e.paid+e.use;d.method=e.method;
    const sign=incoming?1:-1;
    return post(s,d,[[bank(e.method),e.paid*sign],
      [incoming?'Receivable':'Payable',-(d.total-left)*sign],
      [incoming?'Customer advance':'Supplier advance',(e.use-left)*sign]]);
  }
  function move(s,e,d){
    const lot=s.lots[e.lot];
    check(Object.hasOwn(s.lots,e.lot)&&lot,'Select a valid batch.');
    const item=s.items[lot.sku];
    const scrap=e.kind==='scrap';
    const n=scrap?e.units:e.packs*item.size;
    check(positive(n,1e8)&&(scrap||positive(e.packs)),'Check quantity.');
    d.lot=lot.id;d.units=n;d.sku=lot.sku;d.batch=lot.batch;
    if(e.kind==='recall'){
      check(n<=lot.allocated,'Too many packs requested.');
      d.cost=roundPart(lot.allocatedCost,n,lot.allocated);
      lot.allocated-=n;lot.allocatedCost-=d.cost;
      lot.onHand+=n;lot.value+=d.cost;
      return post(s,d,[['Inventory',d.cost],['Online inventory',-d.cost]]);
    }
    d.cost=consume(lot,n);
    if(scrap){
      d.reason=required(e.reason,'Reason');
      lot.scrap+=n;lot.scrapValue+=d.cost;
    }else{
      check(lot.expiry>=month(e.at)&&item.retail<=lot.mrp&&item.wholesale<=lot.mrp,'Expired batch or rates above batch MRP.');
      lot.allocated+=n;lot.allocatedCost+=d.cost;
    }
    return post(s,d,[[scrap?'Quarantine':'Online inventory',d.cost],['Inventory',-d.cost]]);
  }
  function apply(s,e){
    check(e&&uid(e.id)&&!s.ids[e.id]&&positive(e.at,8640000000000000)&&e.at>=s.lastAt,'Repeated event, invalid date or clock moved backwards.');
    s.ids[e.id]=true;s.seq++;s.lastAt=e.at;
    if(e.kind==='item')return setItem(s,e);
    if(e.kind==='party')return setParty(s,e);
    const party=e.party?code(e.party):'',p=s.parties[party];
    const d={id:e.id,no:nextNo(s,e.kind,e.at),at:e.at,kind:e.kind,party,name:p?.name||'Walk-in',phone:p?.phone||'',gstin:p?.gstin||'',address:p?.address||''};
    switch(e.kind){
      case 'purchase': case 'sale':return invoice(s,e,d);
      case 'saleReturn': case 'purchaseReturn':return returns(s,e,d);
      case 'receipt': case 'payment':return voucher(s,e,d);
      case 'release': case 'scrap': case 'recall':return move(s,e,d);
      case 'expense':
        payCheck(e);check(e.paid>0,'Enter an expense amount.');
        d.reason=required(e.reason,'Description');d.total=e.paid;d.method=e.method;
        return post(s,d,[['Expenses',d.total],[bank(e.method),-d.total]]);
      case 'journal':
        check(['Capital','Withdrawal','Cash deposit','Cash withdrawal'].includes(e.type)&&money(e.amount)&&e.amount>0,'Invalid cash adjustment.');
        d.reason=required(e.reason,'Description');d.total=e.amount;d.type=e.type;
        const accounts={'Capital':['Cash','Capital'],'Withdrawal':['Capital','Cash'],'Cash deposit':['Bank','Cash'],'Cash withdrawal':['Cash','Bank']}[e.type];
        return post(s,d,[[accounts[0],e.amount],[accounts[1],-e.amount]]);
      default:throw new Error('Unknown entry.');
    }
  }
  function replay(log){
    check(Array.isArray(log),'Invalid book.');
    const s=empty();
    for(const e of log)apply(s,e);
    return s;
  }
  // Clone as one object graph; references between invoice index and list matter.
  function append(s,e){
    const next=structuredClone(s);
    apply(next,e);
    return next;
  }
  function balances(s,from='',to='9999',party=''){
    const result={};
    for(const j of s.journal)if(day(j.at)>=from && day(j.at)<=to && (!party||party===j.party))
      result[j.account]=(result[j.account]||0)+j.value;
    return result;
  }
  return {check,uid,empty,copy,day,month,roundPart,taxPart,line,factor,advance,apply,replay,append,balances};
})();
if(typeof module!=='undefined')module.exports=Navya;
