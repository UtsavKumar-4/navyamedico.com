'use strict';
const crypto = require('node:crypto');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const orderIdOk = id => typeof id === 'string' && /^NM[A-Za-z0-9]{20}$/.test(id);
const gatewayIdOk = (id, prefix) => typeof id === 'string' && new RegExp('^'+prefix+'_[A-Za-z0-9]+$').test(id);
function isTestProject(project) {
  return project === 'demo-navya-payments' || /^navya-medico-payments-test-[a-z0-9-]+$/.test(project || '');
}
function testKey(key) { return typeof key === 'string' && /^rzp_test_[A-Za-z0-9]+$/.test(key); }
function sign(raw, secret) { return crypto.createHmac('sha256', secret).update(raw).digest('hex'); }
function validSignature(raw, secret, signature) {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  return crypto.timingSafeEqual(Buffer.from(sign(raw, secret),'hex'), Buffer.from(signature,'hex'));
}
function admin(token) {
  return token?.admin === true && token.email_verified === true && token.email === 'navyamedico2020@gmail.com';
}
function quote(order, catalog) {
  assert(order && orderIdOk(order.id) && order.payMethod === 'upi' && order.status === 'Placed' &&
    order.paymentStatus === 'Pending online payment', 'Order is not eligible');
  assert(typeof order.userId === 'string' && order.userId.length > 0, 'Missing owner');
  assert(['retail','wholesale'].includes(order.store), 'Invalid store');
  assert(Array.isArray(order.items) && order.items.length >= 1 && order.items.length <= 5 && Array.isArray(catalog), 'Invalid items');
  let total = 0;
  const seen = new Set();
  for (const line of order.items) {
    assert(line && typeof line.productId === 'string' && !seen.has(line.productId), 'Duplicate/invalid product');
    seen.add(line.productId);
    const entries = catalog.filter(p => p?.id === line.productId);
    assert(entries.length === 1, 'Product missing or ambiguous');
    const p = entries[0];
    // Sandbox intentionally supports non-prescription test goods only.
    assert(p.rx === false && ['otc','surgical','baby'].includes(p.category), 'Product requires compliance review');
    assert(Number.isInteger(line.qty) && line.qty >= 1 && line.qty <= 50 &&
      Number.isInteger(p.stock) && p.stock >= line.qty, 'Invalid quantity or insufficient stock');
    assert(Number.isFinite(p.mrp) && p.mrp > 0 && Number.isFinite(p.discount) &&
      p.discount >= 0 && p.discount <= 100, 'Invalid catalogue price');
    const price = Math.round(p.mrp * (1-p.discount/100));
    assert(Number.isSafeInteger(price) && price > 0 && line.price === price &&
      line.name === p.name && line.pack === p.pack, 'Order prices or product details changed');
    total += price * line.qty;
  }
  assert(Number.isSafeInteger(total) && total === order.total &&
    total >= (order.store === 'retail' ? 500 : 2000) && total <= 10000000, 'Order total invalid');
  return total * 100;
}
function capturedPayment(payment, intent) {
  return !!payment && !!intent && gatewayIdOk(payment.id,'pay') &&
    gatewayIdOk(intent.gatewayOrderId,'order') && payment.order_id === intent.gatewayOrderId &&
    payment.amount === intent.amount && payment.currency === 'INR' &&
    payment.status === 'captured' && payment.captured === true && payment.method === 'upi' &&
    payment.amount_refunded === 0 && !payment.refund_status;
}
function verifiedPatch(payment, intent, now) {
  assert(capturedPayment(payment,intent), 'Payment not captured or mismatched');
  return {paymentStatus:'Test payment verified', paymentMode:'razorpay_test', paymentVerifiedAt:now,
    testPaymentId:payment.id};
}
module.exports={isTestProject,testKey,sign,validSignature,admin,quote,capturedPayment,verifiedPatch,orderIdOk,gatewayIdOk};
