'use strict';
// Small, dependency-free A4 proof for the pilot. The printable HTML view
// preserves Unicode names. Avoid printing misleading replacement glyphs.
function orderPDF(order,invoice){
  const ascii=s=>String(s).replace(/[\r\n\t]/g,' ');
  const rows=[['NAVYA MEDICO    /    '+invoice.number,16],['ONLINE ORDER   |   STAGING COPY - NOT A TAX INVOICE',10],
    ['Order '+order.id+'    '+order.store+'    '+new Date(invoice.at).toISOString().slice(0,10)+' UTC',10],
    ['Customer: '+ascii(order.name).slice(0,70),10],['Cash on delivery - payment not verified',10],
    ['Item / Batch                                     Qty     Rate       INR',10]];
  const fmt=n=>(n/100).toFixed(2);
  for(const l of order.items){
    rows.push([(ascii(l.name).slice(0,28)+' / '+ascii(l.batch).slice(0,15)).padEnd(46)+
      String(l.qty).padStart(6)+fmt(l.pricePaise).padStart(10)+fmt(l.grossPaise).padStart(11),10]);
  }
  rows.push(['Total INR '+fmt(order.totalPaise)+'     Included tax (estimate) INR '+fmt(order.taxPaise),11]);
  rows.push(['Use the full order view for pack, expiry and complete item names.',9]);
  if(rows.some(([s])=>/[^\x20-\x7e]/.test(s)))return null;
  const body=rows.map(([s,size],i)=>'BT /F1 '+size+' Tf 44 '+(791-i*18)+' Td ('+s.replace(/([()\\])/g,'\\$1')+') Tj ET\n').join('');
  const objs=['<</Type /Catalog /Pages 2 0 R>>','<</Type /Pages /Kids [3 0 R] /Count 1>>',
    '<</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources <</Font <</F1 5 0 R>>>>>>',
    '<</Length '+body.length+'>>\nstream\n'+body+'endstream','<</Type /Font /Subtype /Type1 /BaseFont /Courier>>'];
  let pdf='%PDF-1.4\n', offsets='';
  objs.forEach((obj,i)=>{offsets+=String(pdf.length).padStart(10,'0')+' 00000 n \n';pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';});
  const xref=pdf.length;
  pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets+'trailer\n<</Root 1 0 R /Size 6>>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(pdf,'ascii').toString('base64');
}
module.exports={orderPDF};
