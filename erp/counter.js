'use strict';
(()=>{
const E=Navya,app=document.getElementById('app'),dialog=document.getElementById('dialog');
const $=id=>(dialog.open&&dialog.querySelector('#'+id))||document.getElementById(id);
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(n/100);
const rupees=n=>(n/100).toFixed(2);
const now=()=>Date.now(), today=()=>E.day(now());
const date=t=>new Date(t).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});
const time=t=>new Date(t).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});
const val=id=>$(id).value.trim(), checked=id=>$(id).checked;
const dec=v=>/^\d+(\.\d{1,2})?$/.test(v.trim())?Math.round(Number(v)*100):NaN;
const cents=id=>dec(val(id));
const count=id=>/^\d+$/.test(val(id))?Number(val(id)):NaN;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(title,action,value='',style='',attr='')=>`<button type="button" data-act="${action}" data-val="${esc(value)}" class="${style}" ${attr}>${title}</button>`;
const field=(name,id,v='',type='text',attr='')=>`<label>${name}<input id="${id}" value="${esc(v)}" type="${type}" autocomplete="off" ${attr}></label>`;
const num=(name,id,v=0,min=0)=>field(name,id,v,'number',`min="${min}" step="1"`);
const cash=(name,id,v='0.00')=>field(name,id,v,'number','min="0" step="0.01"');
const tick=(name,id,v=false)=>`<label class="tick"><input id="${id}" type="checkbox" ${v?'checked':''}>${name}</label>`;
const opts=(list,selected='')=>list.map(entry=>{
 const [v,n]=Array.isArray(entry)?entry:[entry,entry];
 return `<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(n)}</option>`;
}).join('');
const select=(name,id,list,selected='')=>`<label>${name}<select id="${id}">${opts(list,selected)}</select></label>`;
const table=(cols,rows,empty='No entries yet.')=>`<div class="scroll"><table><thead><tr>${cols.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(v=>`<td>${v}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${cols.length}" class="empty">${empty}</td></tr>`}</tbody></table></div>`;
const label=(t,style='')=>`<span class="tag ${style}">${esc(t)}</span>`;
const metric=fields=>`<div class="metrics">${fields.map(([a,b])=>`<div class="card"><small>${a}</small><strong>${b}</strong></div>`).join('')}</div>`;
const brand='<div class="brand"><span class="mark">℞</span><div><strong>Navya Medico</strong><small>Pharmacy ERP</small></div></div>';
const names={sale:'Sale',purchase:'Purchase',saleReturn:'Sales return',purchaseReturn:'Purchase return',receipt:'Receipt',payment:'Payment',expense:'Expense',journal:'Cash transfer',release:'To website',recall:'From website',scrap:'Quarantine'};
const tiers=[['retail','A · Retail'],['wholesale','B · Wholesale'],['special','C · Special dealer']];
const methods=['Cash','UPI','Card','Bank'];
const pages=[
 ['sale','New sale','＋','F2'],['purchase','Purchase','⇣','F3'],['history','Bill register','≣','F6'],
 ['stock','Stock & batches','▤','F4'],['items','Item master','⊞'],['parties','Parties','♙'],['returns','Returns & scrap','↶'],
 ['accounts','Accounts','₹'],['reports','Reports','▥'],['web','Web stock','↔'],['backup','Backup & sync','⚙']
];
let book,state,keys,record,trial=false,monitor=false,busy=false,page='sale',timer,lockTimer,selected='',cart=[],customer='',supplier='',lastBill='';
const customers=kind=>Object.values(state.parties).filter(p=>p.kind===kind).map(p=>[p.id,p.name+' · '+p.id]);
const lists=()=>Object.values(state.lots).sort((a,b)=>a.expiry.localeCompare(b.expiry));
const stamp=()=>({id:Vault.id(),at:now()});
const title=()=>pages.find(p=>p[0]===page)[1];
const message=(msg,fail=false)=>{
 clearTimeout(timer);
 if(dialog.open&&fail){$('alert').hidden=false;$('alert').textContent=msg;return;}
 const t=$('toast');t.textContent=msg;t.className=fail?'error':'';t.hidden=false;
 timer=setTimeout(()=>t.hidden=true,fail?7000:3400);
};
function modal(heading,html){
 dialog.innerHTML=`<div class="head"><h2>${esc(heading)}</h2>${button('✕','close','','ghost','aria-label="Close"')}</div><div id="alert" class="errorBox" role="alert" hidden></div>${html}`;
 if(!dialog.open)dialog.showModal();
}
function saveFile(name,data,type='application/json'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));
 a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function fresh(){return {v:1,id:Vault.id(),log:[],ack:0,web:{},asOf:0,pending:null};}
function sample(){
 const b=fresh(),ts=now()-60000;
 const add=(kind,v)=>{const e={kind,at:ts,id:Vault.id(),...v};b.log.push(e);return e.id;};
 for(const [id,name,kind,tier] of [['S1','Demo Distributors','supplier','retail'],['C1','Sample Clinic','customer','wholesale'],['C2','Demo Dealer','customer','special'],['C3','Sample customer','customer','retail']])
   add('party',{party:{id,name,kind,tier,phone:'',gstin:'',address:''}});
 const rows=[];
 for(const [sku,name,buy,retail,wholesale,special,size,qty,free] of [
   ['NM01','Sample Medicine A',800,5000,1000,900,10,100,20],
   ['NM02','Sample Medicine B',2000,4500,2600,2500,10,50,5],
   ['NM03','Demo wellness syrup',6000,10500,7800,7500,1,18,0],
   ['NM04','Sample cotton roll',900,2300,1450,1300,1,4,0],
   ['NM05','Demo Rx tablet',2100,6600,4100,3900,15,20,0]]){
   const item={sku,name,buy,retail,wholesale,special,size,box:10,pack:size>1?'Strip':sku==='NM03'?'Bottle':'Pack',rack:'A-'+sku.slice(-2),hsn:'',gst:0,barcode:sku,company:'Sample Labs',mrp:retail,min:5,max:150,disc:0,threshold:0,volume:0,deal:sku==='NM01'?10:0,free:sku==='NM01'?2:0,channel:'wholesale',schemeBatch:'',until:'',rx:sku==='NM05'};
   add('item',{item});rows.push({sku,unit:'pack',batch:'B-'+sku,expiry:E.month(ts+(sku==='NM04'?35:540)*86400000),mrp:retail,qty,rate:buy,free,discount:0});
 }
 add('purchase',{party:'S1',lines:rows,ref:'DEMO-001',method:'Cash',paid:0,confirmed:false,expected:100*800+50*2000+18*6000+4*900+20*2100});
 return b;
}
function localLock(){
 if(busy){lockTimer=setTimeout(localLock,5000);return;}
 CounterLink.logout();book=state=keys=undefined;
 if(dialog.open)dialog.close();
 dialog.replaceChildren();$('paper').replaceChildren();$('toast').hidden=true;cart=[];lastBill='';customer=supplier=selected='';trial=monitor=false;
 showLock();
}
function idle(){clearTimeout(lockTimer);if(book&&!trial)lockTimer=setTimeout(localLock,15*60000);}
function showLock(err=''){
 app.innerHTML=`<div class="lock"><section class="card stack">${brand}<h2>${record?'Unlock practice book':'Start a new practice book'}</h2>
 <p>Private pilot · Use test data only. This book stays in this browser on this laptop. Keep your passphrase and an exported backup safe.</p>
 ${err?'<div class="errorBox">'+esc(err)+'</div>':''}
 ${field('Book passphrase · 12+ characters','password','','password','maxlength="200"')}
 ${record?'':field('Repeat passphrase for a new book','repeat','','password','maxlength="200"')}
 ${button(record?'Unlock book':'Create empty book','unlock','','primary full')}
 ${button('Try sample stock','demo','','full')}
 <details><summary>Restore or recover</summary><p>Restore only on a fresh profile. An existing book cannot be overwritten. Use the original passphrase above.</p>
 ${record?button('Export previous encrypted snapshot','previous'):field('Encrypted backup','restoreFile','','file','accept=".json"')+button('Restore backup','restore')}</details>
 ${CounterLink.project?button('View synced admin reports','monitorLogin'):''}</section></div>`;
}
async function boot(){
 try{record=await Vault.access();}
 catch{record=null;message('Local storage is unavailable. Only sample practice will work.',true);}
 if(record)showLock();else startTrial();
}
function startTrial(){trial=true;monitor=false;keys=null;book=sample();state=E.replay(book.log);go('sale');}
async function persist(next){
 E.check(!monitor,'Read-only monitor.');
 if(!trial){
   const bytes=new TextEncoder().encode(JSON.stringify(next.log)).length;
   E.check(bytes<=(CounterLink.project?3000000:16000000),'Practice book at capacity. Export a backup before continuing.');
   const packet=await Vault.seal(keys,next);
   record=await Vault.access(packet,record?.rev??null);
 }
 book=next;
}
async function unlock(restore=false){
 const pass=$('password').value;
 if(restore||record){
   let packet=restore?null:await Vault.access();
   if(!restore)E.check(packet,'Book missing. Reopen the app and restore your backup.');
   if(restore){
     E.check(!record,'Cannot overwrite an existing book.');
     const f=$('restoreFile').files[0];E.check(f&&f.size<=34000000,'Choose a backup under 34 MB.');
     packet=JSON.parse(await f.text());
   }
   const opened=await Vault.open(packet,pass),b=opened.book;
   E.check(b.v===1&&E.uid(b.id)&&Number.isSafeInteger(b.ack)&&b.ack>=0&&b.ack<=b.log.length,'Unsupported book.');
   E.check(!b.pending||(b.pending.kind==='recall'&&b.ack===b.log.length&&E.uid(b.pending.id)),'Invalid pending operation.');
   const loaded=E.replay(b.log);
   record=restore?await Vault.access(packet,null):packet;
   keys=opened.keys;state=loaded;book=b;
 }else{
   E.check(pass===$('repeat').value,'Passphrases do not match.');
   keys=await Vault.derive(pass);const b=fresh();await persist(b);state=E.empty();
 }
 trial=monitor=false;idle();go('sale');
}
async function commit(data){
 E.check(!book.pending,'Finish the pending web recall before making another entry.');
 const e={...data,...stamp()},next=E.append(state,e);
 await persist({...book,log:[...book.log,e]});state=next;
 if(dialog.open)dialog.close();
 if(CounterLink.connected())setTimeout(()=>autoSync(),500);
 return state.bills[e.id];
}
function go(target){
 page=target;cart=[];selected='';customer=supplier='';render();
}
function render(){
 const views={sale:counter,purchase:counter,items:masters,stock:stock,parties:parties,accounts:accounts,history:historyView,returns:returnsView,reports:reports,web:webView,backup:backup};
 const status=monitor?'Read-only monitor':trial?'Sample data':CounterLink.project?(book.log.length-book.ack)+' unsynced entries':'Local book';
 app.innerHTML=`<div id="shell"><aside>${brand}<nav>${pages.filter(p=>!monitor||['reports','stock','history','web'].includes(p[0])).map(([k,v,i,key])=>
  (k==='stock'?'<div class="section">Inventory</div>':k==='accounts'?'<div class="section">Business</div>':'')+
  button('<span class="ico" aria-hidden="true">'+i+'</span>'+v+(key?'<kbd>'+key+'</kbd>':''),'go',k,page===k?'active':'')).join('')}</nav>
  <div class="foot"><small>Single counter · Pilot</small>${button('↗  '+(trial?'Open private book':'Lock counter'),'lock')}</div></aside>
  <div id="content"><header><div><small>Navya Medico &nbsp; / &nbsp; ${date(now())}</small><h1>${title()}</h1></div>
  <div class="row"><span id="syncState" class="status">● ${esc(status)}</span>${button('कैसे चलाएँ','help','','mini')}${button(trial?'Open private book':'Lock','lock','','mini')}</div></header>
  ${trial?'<div class="notice"><span><b>Practice mode</b> · Sample entries reset when you leave. Use test data only.</span>'+button('Reset sample','reset','','mini')+'</div>':
   '<div class="notice">Staging · Practice only. Receipts are not tax invoices.'+(book.pending?' Web recall waiting for reconnection.':'')+'</div>'}
  <main class="stack" id="view"></main></div></div>`;
 views[page]();
}
function near(expiry){return expiry<=E.month(now()+86400000*60);}
function badge(l){
 if(l.expiry<E.month(now()))return label('Expired','bad');
 if(near(l.expiry))return label('Near expiry','warn');
 return '';
}
function stockText(n,p){
 const packs=Math.floor(n/p.size),loose=n%p.size;
 return (packs||!loose?packs+' '+p.pack+(packs===1?'':'s'):'')+(loose?(packs?' + ':'')+loose+' loose':'');
}
function counter(){
 const buy=page==='purchase';
 $('view').innerHTML=`<div class="pos"><div class="stack">
 <section class="card"><div class="head"><h2>${buy?'Receive items':'Find medicine'}</h2>${buy?button('+ New item','editItem','','mini'):'<small>Search by name, SKU, batch or barcode</small>'}</div>
 <div class="formgrid">${field(buy?'Item or barcode':'Scan or search','search','','search','placeholder="Type to filter, then press Enter"')}
 <div class="catalog" id="catalog"></div><div class="formgrid" id="entry"></div></div></section>
 <section class="card"><div class="head"><h2>${buy?'Purchase lines':'Bill items'}</h2>${button('Clear items','clear','','mini')}</div><div id="lines"></div></section>
 </div><div class="stack checkout"><section class="card"><div class="head"><h2>${buy?'Supplier bill':'Checkout'}</h2>${button('+ Party','editParty','','mini')}</div>
 <div class="formgrid">${select(buy?'Supplier':'Customer / price list','party',[[ '',buy?'Choose supplier':'Walk-in · Retail'],...customers(buy?'supplier':'customer')],buy?supplier:customer)}
 ${buy?field('Supplier invoice no.','ref'):'<div id="tier"></div>'}
 <div class="summary" id="totals"></div>
 ${select('Payment method','method',methods)}
 ${select('Settlement','settlement',[['full','Full payment'],['part','Part payment'],['credit','Credit / due']])}
 <div id="partial" hidden>${cash(buy?'Paid to supplier ₹':'Received ₹','part')}</div>
 <div id="due"></div>
 ${tick(buy?'I confirm payment to the supplier':'I confirm payment received','paid')}
 <div id="rx" hidden>${tick('Prescription independently reviewed','review')}</div>
 ${button(buy?'Save purchase · F10':'Save bill · F10','postBill','','primary full','id="save"')}
 <small>Rates include tax. UPI and card receipts require manual confirmation. No money moves here.</small></div></section>
 <div id="previous"></div></div></div>`;
 $('search').oninput=catalog;
 $('search').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const b=$('catalog').querySelector('button');if(b){choose(b.dataset.val);$('qty')?.select();}}};
 $('party').onchange=()=>{
   if(buy){supplier=val('party');$('paid').checked=false;}
   else{
     if(cart.length&&!confirm('Change customer and recalculate prices and discounts?')){$('party').value=customer;return;}
     const old=customer;customer=val('party');
     try{for(const row of cart)E.line(state,{...row,discount:null},'sale',tier(),now());}catch(e){customer=old;$('party').value=old;message(e.message,true);return;}
     for(const l of cart)l.discount=null;
     $('paid').checked=false;$('review').checked=false;catalog();
   }
   drawCart();
 };
 $('settlement').onchange=()=>{$('paid').checked=false;settle();};
 $('method').onchange=()=>$('paid').checked=false;$('part').oninput=()=>{$('paid').checked=false;settle();};
 catalog();drawCart();
}
const tier=()=>state.parties[customer]?.tier||'retail';
function catalog(){
 const q=val('search').toLowerCase(),buy=page==='purchase';
 const rows=(buy?Object.values(state.items):lists().filter(l=>l.onHand&&l.expiry>=E.month(now())))
   .filter(l=>{const i=state.items[l.sku];return [l.sku,i.name,i.barcode,l.batch,i.company].join(' ').toLowerCase().includes(q);})
   .sort((a,b)=>Number(state.items[b.sku].barcode.toLowerCase()===q&&!!q)-Number(state.items[a.sku].barcode.toLowerCase()===q&&!!q)||a.sku.localeCompare(b.sku)).slice(0,60);
 if(!rows.some(l=>(buy?l.sku:l.id)===selected))selected=rows.length?(buy?rows[0].sku:rows[0].id):'';
 $('catalog').innerHTML=rows.map(l=>{
    const i=state.items[l.sku],key=buy?l.sku:l.id;
    return button(`<span><b>${esc(i.name)} ${i.rx?label('Rx','warn'):''} ${buy?'':badge(l)}</b><small>${esc(i.sku)} · ${buy?esc(i.company):esc(l.batch)+' · Exp '+esc(l.expiry)} · ${esc(i.pack)} × ${i.size}</small></span>
    <span class="num"><b>${money(buy?i.buy:i[tier()])}</b><small>${buy?'Purchase / pack':esc(stockText(l.onHand,i))}</small></span>`,'pick',key,'pick'+(selected===key?' chosen':''));
 }).join('')||'<p>'+(buy?'Create an item in Item master.':'No available stock found. Receive a purchase or change the search.')+'</p>';
 editor();
}
function choose(key){
 selected=key;$('catalog').querySelectorAll('button').forEach(b=>b.classList.toggle('chosen',b.dataset.val===key));editor();
}
function editor(){
 if(!selected){$('entry').innerHTML='';return;}
 const buy=page==='purchase',item=state.items[buy?selected:state.lots[selected].sku];
 const units=[['pack',item.pack],['box','Box · '+item.box+' packs'],...(item.size>1?[['loose','Loose unit']]:[])];
 $('entry').innerHTML=`<div class="fields">
 ${buy?field('Batch','batch')+field('Expiry','expiry','','month')+cash('MRP / pack ₹','mrp',rupees(item.mrp))+cash('Buy / pack ₹','buy',rupees(item.buy))+num('Free packs','free'):''}
 ${select('Unit','unit',units)}${num('Quantity','qty',1,1)}${cash(buy?'Discount %':'Discount % · blank = auto','discount',buy?'0':'')}
 </div><div class="row between"><div id="calc" class="grow"></div>${button(buy?'Add item':'Add to bill','add','','primary','id="add"')}</div>`;
 $('entry').oninput=calc;
 $('entry').onkeydown=e=>{
   if(e.key!=='Enter')return;e.preventDefault();
   const fields=Array.from($('entry').querySelectorAll('input,select')),pos=fields.indexOf(e.target);
   if(pos<0){if(e.target.id==='add')$('add').click();return;}
   if(!buy&&e.target.id==='qty'||pos===fields.length-1)$('add').click();
   else fields[pos+1].focus();
 };calc();
}
function entry(){
 const row={qty:count('qty'),unit:val('unit'),discount:val('discount')===''?null:cents('discount')};
 return page==='purchase'?{...row,sku:selected,rate:cents('buy'),batch:val('batch'),expiry:val('expiry'),free:count('free'),mrp:cents('mrp')}:{...row,lot:selected};
}
function calc(){
 try{
  const l=E.line(state,entry(),page,tier(),now());
  const flag=page==='purchase'&&near(l.expiry)?' · Near expiry':'';
  $('calc').textContent=money(l.amount)+(l.free?' · +'+l.free+' free pack(s)':'')+(l.discount?' · '+l.discount/100+'% off':'')+flag;
  $('add').disabled=false;
 }catch(e){$('calc').textContent=e.message;$('add').disabled=true;}
}
const rowsNow=()=>cart.map(r=>E.line(state,r,page,tier(),now()));
function drawCart(){
 const buy=page==='purchase';
 if(!buy)$('tier').innerHTML=label(tiers.find(t=>t[0]===tier())[1])+(state.parties[customer]?.hold?' '+label('On hold','bad'):'');
 const rows=rowsNow();
 $('lines').innerHTML=table(['Item / batch','Qty','Free','Net ₹',''],rows.map((l,i)=>[
  esc(l.name)+'<small>'+esc(l.batch)+' · '+esc(l.expiry)+'</small>',
  l.qty+' '+esc(l.unit==='pack'?l.pack:l.unit)+'<small>'+money(l.rate)+' / pack</small>',l.free+'<small>packs</small>',
  '<b>'+money(l.amount)+'</b><small>'+(buy?'Cost / pack '+money(E.roundPart(l.amount-l.tax,l.size,l.moved)):l.discount/100+'% off')+'</small>',
  button('×','remove',i,'ghost danger','aria-label="Remove line"')]),'Choose an item above to start a bill.');
 const sum=k=>rows.reduce((a,l)=>a+l[k],0);
 $('totals').innerHTML=`<small>${buy?'Purchase amount':'Amount due'} · ${rows.length} ${rows.length===1?'item':'items'}</small><div class="total">${money(sum('amount'))}</div><small>Discount ${money(sum('before')-sum('amount'))} &nbsp; · &nbsp; Tax ${money(sum('tax'))}</small>`;
 $('save').disabled=!rows.length;
 $('rx').hidden=buy||!rows.some(l=>l.rx);settle();
 if(lastBill)$('previous').innerHTML=button('View '+esc(state.bills[lastBill].no)+' · '+money(state.bills[lastBill].total),'bill',lastBill,'full');
}
function settle(){
 const amount=rowsNow().reduce((a,l)=>a+l.amount,0),kind=val('settlement');
 $('partial').hidden=kind!=='part';$('paid').parentNode.hidden=kind==='credit';
 const paid=kind==='credit'?0:kind==='full'?amount:cents('part');
 $('due').textContent=kind==='full'?'':!Number.isSafeInteger(paid)||paid>amount?'Check payment amount':'Balance due '+money(amount-paid);
 return {expected:amount,paid,method:val('method'),confirmed:checked('paid')};
}
async function postBill(){
 const buy=page==='purchase',values=settle();
 E.check(val('settlement')!=='part'||values.paid>0&&values.paid<values.expected,'Enter a valid partial payment.');
 const doc=await commit({...values,party:val('party'),reviewed:checked('review'),tier:buy?'':tier(),ref:buy?val('ref'):'',kind:page,lines:cart});
 lastBill=doc.id;go(page);showDoc(doc.id);
}
function masters(){
 $('view').innerHTML=`<section class="card"><div class="head"><h2>Medicines & supplies</h2>${button('+ New item','editItem','','primary')}</div>
 ${table(['Name / SKU','Unit','MRP','Retail','Wholesale','Dealer','Deal',''],Object.values(state.items).map(i=>[
  esc(i.name)+'<small>'+esc(i.sku)+' · '+esc(i.rack)+'</small>',esc(i.pack)+' × '+i.size,money(i.mrp),money(i.retail),money(i.wholesale),i.special?money(i.special):'—',
  i.deal?i.deal+' + '+i.free+'<small>'+esc(i.channel)+'</small>':'—',button('Edit','editItem',i.sku,'mini')]),'Start by creating your first item.')}</section>`;
}
function editItem(sku){
 const p=state.items[sku]||{sku:'',pack:'Strip',size:10,box:10};
 const rate=(n,k)=>cash(n,k,rupees(p[k]||0));
 modal(sku?'Edit item':'New item',`<div class="formgrid"><div class="fields">
 ${field('Item code / SKU','sku',p.sku,'text',sku?'readonly':'')+field('Item name','name',p.name)+field('Company','company',p.company)}
 ${field('Barcode','barcode',p.barcode)+field('Rack','rack',p.rack)+field('HSN','hsn',p.hsn)}
 ${select('Selling pack','pack',['Strip','Pack','Bottle','Piece'],p.pack)+num('Units / pack','size',p.size,1)+num('Packs / box','box',p.box,1)}
 </div><h3>Tax-inclusive rates per pack</h3><div class="fields">
 ${rate('MRP ₹','mrp')+rate('Purchase ₹','buy')+rate('GST %','gst')+rate('A · Retail ₹','retail')+rate('B · Wholesale ₹','wholesale')+rate('C · Dealer ₹ (0 = off)','special')}
 ${num('Min. packs','min',p.min)+num('Max. packs (0 = off)','max',p.max)+tick('Prescription required','rxItem',p.rx)}
 </div><details ${p.deal||p.disc||p.threshold?'open':''}><summary>Counter bonus & discounts</summary><p>Deals use whole paid packs. Volume discount replaces item discount at the threshold. Blank expiry or batch applies to all.</p>
 <div class="fields">${num('Buy packs','deal',p.deal)+num('Free packs','free',p.free)+select('Deal applies to','channel',[['all','All'],['retail','Retail'],['wholesale','Wholesale & dealer']],p.channel)}
 ${field('Specific batch','schemeBatch',p.schemeBatch)+field('Last deal date','until',p.until,'date')+rate('Default discount %','disc')+num('Volume from packs','threshold',p.threshold)+rate('Volume discount %','volume')}</div></details>
 <small>Set units / pack to 1 for items that cannot be split. Changing rates affects future sales. Received batches retain their MRP.</small>
 ${button('Save item','saveItem','','primary')}</div>`);
}
async function saveItem(){
 const p={rx:checked('rxItem')};
 for(const k of ['sku','name','company','barcode','rack','hsn','pack','channel','until','schemeBatch'])p[k]=val(k);
 for(const k of ['size','box','min','max','threshold','deal','free'])p[k]=count(k);
 for(const k of ['mrp','buy','gst','retail','wholesale','special','disc','volume'])p[k]=cents(k);
 if(page==='purchase')E.check(!state.items[p.sku.toUpperCase()],'SKU already exists. Select the existing item.');
 await commit({kind:'item',item:p});if(page==='purchase'){selected=p.sku.toUpperCase();$('search').value='';catalog();}else render();
 message('Item saved.');
}
function parties(){
 $('view').innerHTML=`<section class="card"><div class="head"><h2>Customers & suppliers</h2>${button('+ New party','editParty','','primary')}</div>
 ${table(['Name','Type','Counter rate','Bill dues','Advance',''],Object.values(state.parties).map(p=>[
 esc(p.name)+'<small>'+esc(p.id)+' · '+esc(p.phone)+'</small>',esc(p.kind)+(p.hold?' '+label('Held','warn'):''),
 p.kind==='customer'?esc(p.tier):'—',money(state.docs.filter(d=>d.party===p.id).reduce((a,d)=>a+(d.due||0),0)),money(E.advance(state,p.id)),button('Edit','editParty',p.id,'mini')]),'Add a supplier for purchases or a customer for credit sales.')}
 <p>Counter rates do not grant website access. Approve online dealers separately in Admin.</p></section>`;
}
function editParty(id){
 const p=state.parties[id]||{kind:page==='purchase'?'supplier':'customer'};
 modal(id?'Edit party':'New party',`<div class="formgrid"><div class="cols">
 ${field('Party code','pid',p.id,'text',id?'readonly':'')+field('Name','pname',p.name)+select('Ledger','kind',['customer','supplier'],p.kind)+select('Counter rate for customer','tierName',tiers,p.tier)}
 ${field('Phone','phone',p.phone)+field('GSTIN','gstin',p.gstin)+field('Address','address',p.address)+tick('Hold new transactions','hold',p.hold)}
 </div>${button('Save party','saveParty','','primary')}</div>`);
 if(id||['purchase','sale'].includes(page))$('kind').disabled=true;
}
async function saveParty(){
 const p={id:val('pid').toUpperCase(),name:val('pname'),kind:val('kind'),tier:val('tierName'),phone:val('phone'),gstin:val('gstin'),address:val('address'),hold:checked('hold')};
 if(['sale','purchase'].includes(page)){
  E.check(!state.parties[p.id],'Party code already exists. Select the existing party.');
  if(page==='sale')for(const row of cart)E.line(state,{...row,discount:null},'sale',p.tier,now());
 }
 await commit({kind:'party',party:p});
 if(['purchase','sale'].includes(page)){
  const buy=page==='purchase';$('party').innerHTML=opts([['',buy?'Choose supplier':'Walk-in · Retail'],...customers(p.kind)],p.id);
  if(buy)supplier=p.id;else{customer=p.id;cart.forEach(r=>r.discount=null);catalog();}$('paid').checked=$('review').checked=false;
  drawCart();
 }else render();
 message('Party saved.');
}
function stock(){
 $('view').innerHTML=`<section class="card stack"><div class="head"><h2>Counter inventory</h2>${monitor?'':button('Receive stock','go','purchase','primary')}</div>
 ${field('Search inventory','filter','','search','placeholder="Item, batch, SKU, supplier or rack"')}<div id="result"></div></section>`;
 const show=()=>{
  const q=val('filter').toLowerCase(),totals={};
  for(const l of lists())if(l.expiry>=E.month(now()))totals[l.sku]=(totals[l.sku]||0)+l.onHand;
  $('result').innerHTML=table(['Item / Supplier','Batch / Expiry','Counter','Scrap','Net cost / pack','MRP','Retail / Trade'],lists().filter(l=>{
    const p=state.items[l.sku];return [l.sku,l.batch,l.ref,l.supplier,state.parties[l.supplier].name,p.name,p.rack,p.barcode].join(' ').toLowerCase().includes(q);
  }).map(l=>{
    const i=state.items[l.sku],n=totals[i.sku]||0;
    return [esc(i.name)+'<small>'+esc(l.sku)+' · '+esc(i.rack)+' · '+esc(state.parties[l.supplier].name)+' / '+esc(l.ref)+'</small>',
     esc(l.batch)+'<small>'+esc(l.expiry)+'</small>'+badge(l),
     esc(stockText(l.onHand,i))+(n<i.min*i.size?' '+label('Low','warn'):i.max&&n>i.max*i.size?' '+label('High','warn'):''),
     esc(stockText(l.scrap,i)),l.onHand?money(E.roundPart(l.value,i.size,l.onHand)):'—',money(l.mrp),money(i.retail)+' / '+money(i.wholesale)];
  }),'No matching receipt. Each incoming lot retains its own cost.');
 };$('filter').oninput=show;show();
}
function showDoc(id){
 const b=state.bills[id];E.check(b,'No document selected.');
 const invoice=`<div class="invoice"><div class="head"><h1>Navya Medico</h1>${label('PRACTICE · NOT A TAX INVOICE','warn')}</div>
 <p>${esc(names[b.kind])} &nbsp; <b>${esc(b.no)}</b> &nbsp; ${date(b.at)} · ${time(b.at)}</p>
 <p>${esc(b.name)} · ${esc(b.phone)} ${b.gstin?' · GSTIN '+esc(b.gstin):''} ${b.ref?' · Supplier invoice '+esc(b.ref):''}</p>
 ${b.address?'<p>'+esc(b.address)+'</p>':''}
 ${b.lines?table(['Item / Batch / Exp.','Qty','Free','Pack ₹','Disc.','Amount'],b.lines.map(l=>[
    esc(l.name)+'<small>'+esc(l.batch)+' / '+esc(l.expiry)+' · '+esc(l.pack)+' × '+l.size+' · MRP '+money(l.mrp)+'</small><small>HSN '+esc(l.hsn)+' · GST '+l.gst/100+'%</small>',
    l.qty+' '+esc(l.unit==='pack'?l.pack:l.unit),l.free+' pk',money(l.rate),l.discount/100+'%',money(l.amount)])):''}
 ${b.origin?'<p>Against '+esc(b.origin)+'</p>':''}
 ${b.units?'<p>'+esc(b.sku)+' · '+esc(b.batch)+' · '+b.units+' base units</p>':''}
 ${b.reason?'<p>'+esc(b.type)+' '+esc(b.reason)+'</p>':''}
 ${b.allocations?table(['Applied to','Amount'],b.allocations.map(a=>[esc(a.no),money(a.amount)])):''}
 <div class="line"></div>
 ${b.tax!==undefined?'<p>Estimated tax included '+money(b.tax)+'</p>':''}
 ${b.total!==undefined?'<h2>Total '+money(b.total)+'</h2>':''}
 ${b.paid!==undefined?'<p>'+esc(b.method)+' · Paid at entry '+money(b.paid)+'</p>':''}
 ${b.due!==undefined?'<p>Current outstanding '+money(b.due)+'</p>':''}
 ${b.refund!==undefined?'<p>Cash refund '+money(b.refund)+'</p>':''}
 ${b.use!==undefined?'<p>Advance used '+money(b.use)+' · New advance '+money(b.advance)+'</p>':''}
 </div>`;
 modal('Document preview',invoice+'<div class="line"></div><div class="row">'+button('Print / Save PDF','print','','primary')+button('Done','close')+'</div>');
}
function historyView(){
 $('view').innerHTML=`<section class="card stack">${field('Search bills and vouchers','filter','','search','placeholder="Number, name, supplier reference or date"')}<div id="register"></div></section>`;
 const draw=()=>{
  const q=val('filter').toLowerCase();
  $('register').innerHTML=table(['Reference','Date','Type','Party','Total','Due',''],state.docs.slice().reverse().filter(b=>[b.no,b.name,b.ref,E.day(b.at),names[b.kind]].join(' ').toLowerCase().includes(q)).map(b=>
   [b.no,date(b.at),names[b.kind],esc(b.name),money(b.total||0),money(b.due||0),button('View / print','bill',b.id,'mini')]));
 };$('filter').oninput=draw;draw();
}
function returnsView(){
 $('view').innerHTML=`<section class="card stack"><h2>Returns & quarantine</h2>
 ${select('Action','type',[['saleReturn','Customer return → quarantine'],['scrap','Damaged / expired → quarantine'],['purchaseReturn','Return to supplier']])}
 <div id="source" class="formgrid"></div></section><section class="card"><h2>Quarantined stock</h2>
 ${table(['Item','Batch','Base units','Supplier','Net carrying cost'],lists().filter(l=>l.scrap).map(l=>[esc(state.items[l.sku].name),esc(l.batch),l.scrap,esc(state.parties[l.supplier].name),money(l.scrapValue)]),'Nothing in quarantine.')}</section>`;
 $('type').onchange=drawReturn;drawReturn();
}
function drawReturn(){
 const kind=val('type'),scrap=kind==='scrap',buy=kind==='purchaseReturn';
 const refs=scrap?lists().filter(l=>l.onHand).map(l=>[l.id,state.items[l.sku].name+' / '+l.batch+' · '+l.onHand+' units']):state.docs.filter(d=>d.kind===(buy?'purchase':'sale')&&d.lines.some(l=>l.returned<l.moved)).reverse().map(d=>[d.id,d.no+' · '+d.name+' · '+money(d.total)]);
 if(!refs.length){$('source').innerHTML='<p>No eligible bill or stock.</p>';return;}
 $('source').innerHTML=`${select(scrap?'Counter batch':'Original bill','origin',refs)}<div id="returnLines"></div>
 <div class="cols">${num('Base units to move (e.g. tablets)','units',1,1)+field('Reason','reason')}</div>
 ${buy?tick('Take units from quarantine, instead of counter stock','fromScrap'):''}
 <div class="strip" id="refundInfo"></div>
 ${!scrap?tick('I confirm the indicated cash refund has been settled','refund'):''}
 ${button('Review & post','return','','primary')}`;
 const refresh=()=>{
   if(!scrap){
     const lines=state.bills[val('origin')].lines;
     $('returnLines').innerHTML=select('Item / remaining base units','returnLine',lines.map((l,i)=>[String(i),l.name+' · '+l.batch+' · '+(l.moved-l.returned)+' available']).filter(([i])=>lines[i].returned<lines[i].moved));
     $('returnLine').onchange=previewReturn;
   }
   previewReturn();
 };
 $('origin').onchange=refresh;$('units').oninput=previewReturn;if(buy)$('fromScrap').onchange=previewReturn;refresh();
}
function returnEvent(){
 return {kind:val('type'),lot:val('origin'),origin:val('origin'),index:$('returnLine')?count('returnLine'):0,units:count('units'),reason:val('reason'),scrap:!!$('fromScrap')&&checked('fromScrap'),confirmed:!!$('refund')&&checked('refund')};
}
function previewReturn(){
 if($('refund'))$('refund').checked=false;
 try{
  const e={...returnEvent(),...stamp(),reason:'preview',confirmed:true};
  const b=E.append(state,e).bills[e.id];
  $('refundInfo').textContent=b.kind==='scrap'?'These units will be blocked from sale.':'Proportional value '+money(b.total)+' · Reduce due '+money(b.total-b.refund)+' · Cash refund '+money(b.refund)+'. Free units included in proration.';
 }catch(e){$('refundInfo').textContent=e.message;}
}
function accounts(){
 $('view').innerHTML=`<section class="card stack"><h2>Post voucher</h2>
 ${select('Voucher','voucher',[['receipt','Customer receipt'],['payment','Supplier payment'],['expense','Expense'],['journal','Cash transfer or capital']])}
 <div class="formgrid" id="form"></div></section><section class="card"><h2>Account entries</h2><div id="entries"></div></section>`;
 $('voucher').onchange=drawVoucher;drawVoucher();
}
const journalTable=rows=>table(['Date','Voucher','Account','Debit','Credit'],rows.map(j=>[date(j.at),button(esc(j.no),'bill',j.id,'mini'),esc(j.account),j.value>0?money(j.value):'—',j.value<0?money(-j.value):'—']));
function drawVoucher(){
 const type=val('voucher'),receipt=type==='receipt',ledger=receipt||type==='payment',transfer=type==='journal';
 $('form').innerHTML=`<div class="cols">
 ${ledger?select('Party','account',customers(receipt?'customer':'supplier'))+'<div id="against"></div>':(transfer?select('Movement','transfer',['Capital','Withdrawal','Cash deposit','Cash withdrawal']):select('Method','mode',methods))+field('Description','reason')}
 ${cash('New amount ₹','amount')+ (ledger?select('Method','mode',methods)+cash('Use available advance ₹','use')+'<div id="available"></div>':'')}</div>
 ${transfer?'':tick('Payment independently confirmed','confirmed')}
 ${button('Save voucher','voucher','','primary')}`;
 const refresh=()=>{
  const id=ledger?val('account'):'';
  if(ledger){
   $('against').innerHTML=select('Adjust bills','billRef',[['','Oldest first · surplus to advance'],...state.docs.filter(b=>b.party===id&&b.due>0).map(b=>[b.id,b.no+' · '+money(b.due)])]);
   $('available').textContent='Available advance '+money(E.advance(state,id));
  }
  $('entries').innerHTML=journalTable(state.journal.filter(j=>!ledger||j.party===id&&['Payable','Receivable','Customer advance','Supplier advance'].includes(j.account)).slice().reverse());
 };
 if(ledger)$('account').onchange=refresh;refresh();
}
async function voucher(){
 const kind=val('voucher'),amount=cents('amount');
 const e=kind==='journal'?{type:val('transfer'),reason:val('reason'),amount}:
  {method:val('mode'),paid:amount,confirmed:checked('confirmed'),...(kind==='expense'?{reason:val('reason')}:{party:val('account'),use:cents('use'),bill:val('billRef')})};
 const d=await commit({kind,...e});render();showDoc(d.id);
}
function reports(){
 $('view').innerHTML=`<section class="card stack"><div class="head"><h2>Counter performance</h2>${monitor?button('Refresh','monitor'):''}</div>
 <div class="cols">${field('From','from',today(),'date')+field('Through','to',today(),'date')}</div>
 <div class="stack" id="figures"></div></section>
 <section class="card"><h2>Reorder now</h2>${table(['Item','Available packs','Minimum','Refill to max'],Object.values(state.items).map(i=>{
   const n=lists().filter(l=>l.sku===i.sku&&l.expiry>=E.month(now())).reduce((v,l)=>v+l.onHand,0)/i.size;
   return n<i.min?[esc(i.name),+n.toFixed(3),i.min,Math.ceil((i.max||i.min)-n)]:null;
 }).filter(Boolean),'No low stock items.')}</section>
 <section class="card"><h2>Expiry watch · next two months and overdue</h2>${table(['Product','Batch','Expiry','On counter'],lists().filter(l=>l.onHand&&near(l.expiry)).map(l=>[esc(state.items[l.sku].name),esc(l.batch),l.expiry+' '+badge(l),esc(stockText(l.onHand,state.items[l.sku]))]),'No at-risk counter batches.')}</section>`;
 function draw(){
  const f=val('from'),t=val('to')||today();
  if(f>t){$('figures').textContent='Check date range.';return;}
  const net=E.balances(state,f,t),closing=E.balances(state,'',t),sales=-(net.Sales||0);
  const margin=sales-(net['Cost of sales']||0),profit=margin-(net.Expenses||0)-(net['Purchase variance']||0);
  const entries=state.docs.filter(d=>E.day(d.at)>=f&&E.day(d.at)<=t);
  const sum=k=>entries.filter(d=>d.kind===k).reduce((a,b)=>a+b.total,0);
  const sums=Object.values(closing);
  $('figures').innerHTML=metric([['Billed incl. tax',money(sum('sale'))],['Net sales ex tax',money(sales)],['Gross margin',money(margin)],['Est. profit',money(profit)]])+
  metric([['Cash at close',money(closing.Cash||0)],['Bank at close',money(closing.Bank||0)],['To collect',money(closing.Receivable||0)],['To pay',money(-(closing.Payable||0))]])+
  `<p>Counter only · Purchase ${money(sum('purchase'))} · Sales returns ${money(sum('saleReturn'))} · Purchase returns ${money(sum('purchaseReturn'))}. Estimates exclude web results and quarantine write-downs.</p>
  <h3>Trial balance · through ${esc(t)}</h3>${table(['Account','Period movement','Closing debit','Closing credit'],[
   ...Object.entries(closing).map(([k,v])=>[esc(k),money(net[k]||0),v>0?money(v):'—',v<0?money(-v):'—']),
   ['<b>Total</b>','',money(sums.reduce((a,b)=>a+Math.max(0,b),0)),money(sums.reduce((a,b)=>a-Math.min(0,b),0))]
  ])}<details><summary>Day book · selected dates</summary>${journalTable(state.journal.filter(j=>E.day(j.at)>=f&&E.day(j.at)<=t))}</details>`;
 }
 $('from').onchange=$('to').onchange=draw;draw();
}
function webView(){
 const rows=lists(),remote=Object.values(book.web),sum=k=>remote.reduce((a,b)=>a+b[k],0);
 $('view').innerHTML=`<section class="card stack">
 <div class="head"><h2>Stock reserved for web orders</h2>${monitor?button('Refresh','monitor'):trial?'':button('Sync settings','go','backup','mini')}</div>
 <p>${trial?'Practice transfers stay on this device. No orders are placed.':CounterLink.project?'Staging only · Availability and sales reflect the last sync.':'This standalone copy is offline. Use sample mode for transfer practice.'} Counter sales use separate units. Only unreserved whole packs can be brought back.</p>
 ${book.asOf?'<small>Synced '+date(book.asOf)+' at '+time(book.asOf)+'</small>'+metric([['Available packs',sum('stock')],['On hold',sum('held')],['Sold',sum('sold')],['Confirmed value',money(sum('revenue'))]]):''}
 ${!monitor&&rows.length&&(trial||CounterLink.project)?`<div class="cols">${select('Batch / invoice','webLot',rows.map(l=>[l.id,state.items[l.sku].name+' · '+l.batch+' / '+l.ref]))+num('Whole packs','packs',1,1)}</div>
 <div class="row">${button('Reserve for web','release','','primary')+button('Bring back to counter','recall')}</div>`:''}
 ${table(['Item / Batch','Counter','Allocated incl. sold','Web available','Held','Sold','Value'],rows.map(l=>{
  const i=state.items[l.sku],r=book.web[l.id];
  return [esc(i.name)+'<small>'+esc(l.batch)+' / '+esc(l.ref)+'</small>',esc(stockText(l.onHand,i)),l.allocated/i.size,trial?l.allocated/i.size:r?.stock??'—',r?.held??'—',r?.sold??'—',r?money(r.revenue):'—'];
 }))}</section>`;
}
function backup(){
 const enabled=!!CounterLink.project&&!trial;
 $('view').innerHTML=`<section class="card stack"><h2>Local backup</h2>
 <p>${trial?'Sample data is temporary. Open a private practice book for encrypted storage and backups.':'Save an encrypted copy after each session. Moving this file, clearing browser data or switching browser profiles can make your book disappear. Restore the backup in a fresh profile using the same passphrase. Avoid private browsing.'}</p>
 <div class="row">${trial?button('Open private book','lock','','primary'):button('Download encrypted backup','export','','primary')+button('Previous save','previous')}</div></section>
 <section class="card stack"><h2>Staging sync</h2>
 ${enabled?`<p>${esc(CounterLink.project)} · ${book.log.length-book.ack} waiting · ${book.asOf?'Last synced '+date(book.asOf)+' '+time(book.asOf):'Never synced'}</p>
 <p>Connecting shares the full practice book with your staging admins. Use one laptop only. Network errors keep entries queued. A pending recall blocks edits until reconciled.</p>
 <div class="row">${CounterLink.connected()?button('Sync now','sync','','primary')+button('Disconnect','disconnect'):button('Connect as admin','login','','primary')}</div>`:'<p>This demo does not connect to Firebase or change the live website.</p>'}</section>`;
}
function loginBox(read){
 modal('Staging admin · '+CounterLink.project,`<div class="stack"><p>${read?'View the last synced book in read-only mode.':'Upload this test book to the staging project and sync automatically while signed in.'}</p>
 ${field('Admin email','adminEmail','','email')+field('Firebase password','adminPassword','','password')}
 ${button(read?'View reports':'Connect and sync','connect',read?'monitor':'sync','primary')}</div>`);
}
async function monitorRead(){
 const result=await CounterLink.call({mode:'monitor'});
 E.check(!result.empty,'No book synced yet.');
 const next=E.replay(result.events);
 book={...fresh(),id:result.book,log:result.events,web:result.web,asOf:result.asOf,ack:result.size};
 state=next;monitor=true;trial=false;idle();dialog.close();go('reports');
}
function request(events,mode='sync'){
 return CounterLink.call({mode,book:book.id,offset:book.ack,previous:book.log[book.ack-1]?.id||'',events});
}
async function sync(){
 E.check(!trial&&!monitor&&CounterLink.connected(),'Connect as staging admin first.');
 // A recall can be in flight after a timeout. Resolve against the server
 // before allowing another counter entry. Never assume returned stock.
 do{
  const pending=book.pending,events=book.log.slice(book.ack,book.ack+40);
  let result;
  if(pending){
   try{result=await request([pending],'recall');}
   catch(e){
    if(!/already reserved or sold/.test(e.message))throw e;
    result=await request([]);
   }
  }else result=await request(events);
  E.check(result.book===book.id&&result.offset===book.ack&&result.size===result.offset+result.events.length&&result.events.length>=events.length,'Server book mismatch. Check backup.');
  E.check(result.size<=book.log.length+(pending?1:0)&&result.events.every((e,i)=>e.id===(pending||events[i])?.id),'Another laptop changed the book. Stop and reconcile.');
  const log=pending&&result.events.length?[...book.log,pending]:book.log;
  const next=log===book.log?state:E.replay(log);
  await persist({...book,log,ack:result.size,web:result.web,asOf:result.asOf,pending:null});state=next;
  if(pending&&!result.events.length)throw Error('Already held or sold. No stock was returned.');
 }while(book.ack<book.log.length);
 if(['web','backup'].includes(page))render();
 else if($('syncState'))$('syncState').textContent='● Synced';
}
async function autoSync(){
 if(!book||busy||monitor||trial||dialog.open||!CounterLink.connected()||!navigator.onLine)return;
 busy=true;
 try{await sync();}
 catch(e){message('Sync paused · '+e.message,true);if(page==='backup')render();}
 finally{busy=false;}
}
async function moveStock(kind){
 const data={kind,lot:val('webLot'),packs:count('packs')};
 E.check(trial||CounterLink.project,'Standalone mode.');
 if(kind==='recall'&&!trial){
  E.check(!book.pending&&book.ack===book.log.length&&CounterLink.connected()&&navigator.onLine,'Sync and connect before a recall.');
  const event={...data,...stamp()};E.append(state,event);
  await persist({...book,pending:event});await sync();
 }else await commit(data);
 render();message(trial?'Practice transfer complete.':'Transfer recorded. Check last sync.');
}
function guide(){
 modal('NAVYA MEDICO · कैसे चलाएँ',`<div lang="hi" class="stack guide">
 <div class="strip">अभ्यास के लिए काल्पनिक नाम और सामान इस्तेमाल करें। यह फ़ाइल असली भुगतान नहीं लेती।</div>
 <section><h3>पहला बिल</h3>
 <p><b>New sale</b> में NM01 चुनें। Walk-in पर एक strip ₹50 है। <b>Customer / price list</b> से Sample Clinic चुनने पर ₹10 और Demo Dealer पर ₹9 दिखेंगे।</p>
 <p>Sample Clinic चुनें, Quantity में 10 लिखें और <b>Add to bill</b> दबाएँ। ₹100 का बिल बनेगा और 2 free मिलेंगे। अभ्यास में payment की पुष्टि करके <b>F10</b> दबाएँ। Stock में 120 में से 108 strips बचेंगी। <b>Bill register</b> से बिल फिर खोल या प्रिंट कर सकते हैं।</p></section>
 <section><h3>खाली बही से शुरू करना</h3>
 <p><b>Open private book</b> में नया पासफ़्रेज़ बनाएँ। इसे सुरक्षित रखें। <b>Parties</b> में supplier जोड़ें। <b>Item master</b> में दवा, पैक में गोलियों की संख्या, MRP और तीनों रेट भरें। ग्राहक को मिलने वाली स्कीम के लिए <b>Counter bonus &amp; discounts</b> खोलें।</p>
 <p><b>Purchase</b> में supplier, invoice number, batch, expiry, खरीद रेट और खरीदी गई मात्रा भरें। सप्लायर से 100 के साथ 20 free मिले हों तो Quantity 100 और Free packs 20 रखें। <b>Add item</b> के बाद भुगतान या उधार चुनकर सेव करें।</p></section>
 <section><h3>उधार और वापसी</h3>
 <p>उधार के लिए नाम वाला ग्राहक और <b>Credit / due</b> चुनें। रकम मिलने पर <b>Accounts → Customer receipt</b> में लिखें। वापस आई दवा <b>Returns &amp; scrap</b> में दर्ज करें। मात्रा सबसे छोटी इकाई में भरें, जैसे 10 गोलियों की एक पूरी strip के लिए 10।</p></section>
 <section><h3>बैकअप और वेबसाइट</h3>
 <p>Sample data बंद करने पर मिट जाता है। अपनी अभ्यास बही में रोज़ <b>Backup &amp; sync → Download encrypted backup</b> से कॉपी रखें। उसी browser और profile में फ़ाइल खोलें। पासफ़्रेज़ भूलने पर बैकअप नहीं खुलेगा।</p>
 <p>इस अभ्यास में Web stock की मात्रा काउंटर से अलग रखी जाती है। वेबसाइट पर wholesale rate देने की मंज़ूरी अलग से Admin में होती है।</p></section>
 <small>F2 · बिक्री &nbsp; F3 · खरीद &nbsp; F4 · स्टॉक &nbsp; F6 · बिल &nbsp; F10 · सेव</small>
 </div>`);
}
function addLine(){
 const data=entry(),line=E.line(state,data,page,tier(),now());
 E.check(!rowsNow().some(l=>page==='sale'?line.lot===l.lot:l.sku===line.sku&&l.batch===line.batch),'Batch already added. Remove the row and enter the combined quantity.');
 cart.push(data);
 $('paid').checked=$('review').checked=false;
 $('search').value='';selected='';catalog();drawCart();$('search').focus();
}
async function run(action,v){
 if(busy){message('Please wait for the current operation.',true);return;}
 if(['lock','go','reset'].includes(action)&&cart.length&&!confirm('Discard the unsaved bill?'))return;
 if(action==='lock'){localLock();return;}
 busy=true;
 try{
  if(monitor)E.check(['go','monitor','close','bill','print','help'].includes(action),'Read-only monitor.');
  switch(action){
   case 'go':if(!monitor||['reports','history','stock','web'].includes(v))go(v);break;
   case 'reset':if(trial){lastBill='';startTrial();}break;
   case 'demo':startTrial();break;
   case 'unlock':case 'restore':await unlock(action==='restore');break;
   case 'close':dialog.close();break;
   case 'help':guide();break;
   case 'export':case 'previous':{
    const packet=action==='export'?record:await Vault.previous();
    E.check(packet,'No snapshot yet.');
    saveFile('Navya-'+today()+'-'+packet.rev.slice(0,8)+'.json',JSON.stringify(packet));break;
   }
   case 'pick':choose(v);$('qty').select();break;
   case 'add':addLine();break;
   case 'remove':case 'clear':
    if(action==='remove')cart.splice(Number(v),1);else cart=[];
    $('paid').checked=$('review').checked=false;drawCart();break;
   case 'postBill':await postBill();break;
   case 'editItem':editItem(v);break;
   case 'saveItem':await saveItem();break;
   case 'editParty':editParty(v);break;
   case 'saveParty':await saveParty();break;
   case 'bill':showDoc(v);break;
   case 'print':$('paper').innerHTML=dialog.querySelector('.invoice').outerHTML;window.print();break;
   case 'return':{
    const event=returnEvent();
    if(!confirm('Post this stock movement? Check quantity in individual units.'))return;
    const d=await commit(event);render();showDoc(d.id);break;
   }
   case 'voucher':await voucher();break;
   case 'release':case 'recall':await moveStock(action);break;
   case 'login':case 'monitorLogin':loginBox(action==='monitorLogin');break;
   case 'connect':{
    const password=$('adminPassword').value;$('adminPassword').value='';
    await CounterLink.login(val('adminEmail'),password);
    if(v==='monitor')await monitorRead();
    else{dialog.close();await sync();message('Book synced.');}
    break;
   }
   case 'monitor':await monitorRead();break;
   case 'sync':await sync();message('Sync complete.');break;
   case 'disconnect':CounterLink.logout();render();break;
  }
 }catch(e){
   if(action==='connect')CounterLink.logout();
   if(book&&!dialog.open&&['web','backup'].includes(page))render();
   message(e.message||'Could not complete this action.',true);
 }finally{busy=false;}
}
dialog.addEventListener('close',()=>{if(!dialog.open){dialog.replaceChildren();$('paper').replaceChildren();}});
document.addEventListener('click',e=>{
 idle();const b=e.target.closest('button[data-act]');
 if(b&&!b.disabled)run(b.dataset.act,b.dataset.val);
});
document.addEventListener('input',idle);
document.addEventListener('keydown',e=>{
 idle();if(e.ctrlKey||e.altKey||e.metaKey||e.repeat||dialog.open)return;
 if(!book){if(e.key==='Enter'&&['password','repeat'].includes(e.target.id))run('unlock');return;}
 if(monitor)return;
 const dest={F2:'sale',F3:'purchase',F4:'stock',F6:'history'}[e.key];
 if(dest){e.preventDefault();run('go',dest);}
 if(e.key==='F10'&&['sale','purchase'].includes(page)){e.preventDefault();run('postBill');}
});
window.addEventListener('online',autoSync);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
window.addEventListener('beforeunload',e=>{if(cart.length||busy){e.preventDefault();e.returnValue=true;}});
setInterval(()=>{if(book&&(book.pending||book.log.length>book.ack))autoSync();},60000);
boot().catch(e=>showLock(e.message));
})();
