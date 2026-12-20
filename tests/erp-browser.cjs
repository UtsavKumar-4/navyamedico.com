'use strict';
// Optional QA. Playwright + local Chromium only. No live URLs or credentials.
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const {build}=require('../erp/build.cjs');
const open=async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'navya-counter-'));
 const file=path.join(root,'NavyaMedico-ERP.html');
 fs.writeFileSync(file,build());
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
 t.after(async()=>{await browser.close();fs.rmSync(root,{recursive:true,force:true});});
 const errors=[];
 async function start(context){
  context=context||await browser.newContext({viewport:{width:1366,height:768},offline:true});
  const page=await context.newPage();
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url());});
  page.on('dialog',d=>d.accept());
  await page.goto(pathToFileURL(file).href);
  await page.locator('#shell, .lock').first().waitFor();
  return page;
 }
 const page=await start();
 return {page,start,errors,root};
};
const act=(page,k,v)=>page.locator('[data-act="'+k+'"]'+(v===undefined?'':'[data-val="'+v+'"]')).first().click();
const close=async p=>{await p.locator('#dialog .invoice').waitFor();await act(p,'close');};
const pass='example practice phrase';
const create=async p=>{
 await act(p,'lock');
 await p.fill('#password',pass);await p.fill('#repeat',pass);
 await act(p,'unlock');await p.waitForSelector('#shell');
};
const unlock=async p=>{
 await p.fill('#password',pass);await act(p,'unlock');await p.waitForSelector('#shell');
};
test('offline browser sale, price tiers, bonus, print, return and transfer',async t=>{
 const {page:p,errors}=await open(t);
 await act(p,'help');assert.match(await p.innerText('#dialog'),/पहला बिल/);await act(p,'close');
 assert.match(await p.innerText('#calc'),/50.00/);
 await p.selectOption('#party','C1');await p.fill('#qty','10');
 assert.match(await p.innerText('#calc'),/100.00.*2 free/);
 await act(p,'add');await p.check('#paid');await p.keyboard.press('F10');
 await p.waitForSelector('#dialog .invoice');
 assert.match(await p.innerText('#dialog'),/POS\d+-000001/);
 await p.evaluate(()=>window.print=()=>{});
 await act(p,'print');await p.emulateMedia({media:'print'});
 assert.ok(await p.isVisible('#paper .invoice'));assert.ok(!await p.isVisible('#app'));
 assert.match(await p.innerText('#paper'),/2 pk/);
 assert.ok((await p.pdf({format:'A4'})).length>5000);
 await p.emulateMedia({media:'screen'});await close(p);
 await act(p,'go','stock');assert.match(await p.innerText('#result'),/108 Strips/);
 await act(p,'go','returns');await p.fill('#units','120');await p.fill('#reason','Return to quarantine');
 await p.check('#refund');await act(p,'return');await close(p);
 await act(p,'go','web');await p.selectOption('#webLot',{label:'Sample Medicine A · B-NM01 / DEMO-001'});
 await p.fill('#packs','8');await act(p,'release');
 assert.match(await p.innerText('#view'),/100 Strips/);
 await p.selectOption('#webLot',{label:'Sample Medicine A · B-NM01 / DEMO-001'});
 await p.fill('#packs','8');await act(p,'recall');
 assert.match(await p.innerText('#view'),/108 Strips/);
 for(const v of ['accounts','reports','history','parties','items','web','backup','purchase','sale']){
  await act(p,'go',v);assert.ok((await p.innerText('#view')).length>20,v);
 }
 assert.deepEqual(errors,[]);
});
test('new encrypted book, new supplier and item, receipt, reload, backup restore and competing tab',async t=>{
 const {page:p,errors,start,root}=await open(t);
 await create(p);
 assert.match(await p.innerText('#catalog'),/No available stock/);
 await p.keyboard.press('F3');await act(p,'editItem');await p.click('#dialog summary');
 for(const [id,v] of Object.entries({sku:'TEST',name:'Practice <safe>',mrp:'50',buy:'8',retail:'50',wholesale:'10',special:'9',deal:'10',free:'2'}))await p.fill('#dialog #'+id,v);
 await act(p,'saveItem');await p.waitForSelector('#dialog',{state:'hidden'});
 await act(p,'editParty');
 await p.fill('#pid','S1');await p.fill('#pname','Demo supplier');await act(p,'saveParty');
 await p.waitForSelector('#dialog',{state:'hidden'});
 await p.fill('#ref','B1');await p.fill('#batch','BX');
 await p.locator('#expiry').evaluate(el=>{el.value='2090-06';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await p.fill('#qty','100');await p.fill('#free','20');await p.fill('#discount','5');await act(p,'add');
 assert.match(await p.innerText('#totals'),/760\.00/);
 await p.selectOption('#settlement','credit');await act(p,'postBill');await close(p);
 await p.reload();await p.fill('#password','incorrect phrase');await act(p,'unlock');
 await p.locator('#toast').filter({hasText:'Wrong passphrase'}).waitFor();
 await unlock(p);assert.match(await p.innerText('#catalog'),/120 Strips/);
 assert.equal(await p.locator('#catalog safe').count(),0);
 const p2=await start(p.context());await unlock(p2);
 for(const tab of [p,p2]){
  await act(tab,'add');await tab.check('#paid');await act(tab,'postBill');
  if(tab===p)await close(tab);else await tab.locator('#toast').filter({hasText:'Another tab'}).waitFor();
 }
 await act(p2,'clear');await act(p2,'lock');await unlock(p2);
 assert.match(await p2.innerText('#catalog'),/119 Strips/);
 await act(p,'go','backup');
 const file=path.join(root,'backup.json');
 const [download]=await Promise.all([p.waitForEvent('download'),act(p,'export')]);
 await download.saveAs(file);assert.doesNotMatch(fs.readFileSync(file,'utf8'),/Practice|supplier/);
 const replacement=await start();await act(replacement,'lock');
 await replacement.locator('details summary').click();
 await replacement.fill('#password',pass);await replacement.setInputFiles('#restoreFile',file);
 await act(replacement,'restore');await replacement.waitForSelector('#shell');
 assert.match(await replacement.innerText('#catalog'),/119 Strips/);
 await act(replacement,'go','history');assert.match(await replacement.innerText('#register'),/POS\d+-000001/);
 assert.deepEqual(errors,[]);
});
test('barcode, Rx gate, due sale, receipt and no horizontal page overflow',async t=>{
 const {page:p,errors}=await open(t);
 await p.fill('#search','NM05');await p.press('#search','Enter');
 await p.press('#qty','Enter');await p.check('#paid');await act(p,'postBill');
 await p.locator('#toast').filter({hasText:'Prescription'}).waitFor();
 await p.selectOption('#party','C3');await p.check('#review');await p.selectOption('#settlement','credit');
 await act(p,'postBill');await close(p);
 await act(p,'go','accounts');await p.selectOption('#account','C3');
 await p.fill('#amount','66');await p.check('#confirmed');await act(p,'voucher');await close(p);
 await act(p,'go','reports');assert.match(await p.innerText('#figures'),/66.00/);
 for(const width of [1366,1024,390]){
  await p.setViewportSize({width,height:768});
  for(const v of ['sale','purchase','reports','stock','history','accounts']){
   await act(p,'go',v);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),v+' at '+width);
  }
 }
 assert.deepEqual(errors,[]);
});
