// Shared by the retail, wholesale and admin pages. Firestore rules enforce writes.
const ShopOrders = (() => {
  'use strict';

  const pendingUPI = o => o.payMethod === 'upi' && o.paymentStatus === 'Pending online payment'
    && o.paymentConfirmedAt == null;
  const paid = o => o.payMethod === 'upi' && o.paymentStatus === 'Paid';
  const canConfirmPayment = o => pendingUPI(o) && Number.isFinite(o.total) && o.total > 0
    && ['Placed', 'Confirmed', 'Packed', 'Out for Delivery', 'Delivered'].includes(o.status);
  const canCancel = (o, uid) => !!uid && o.userId === uid && o.status === 'Placed'
    && ['retail', 'wholesale'].includes(o.store) && (o.stockApplied === undefined || o.stockApplied === false)
    && o.paymentConfirmedAt == null
    && ((o.payMethod === 'cod' && o.paymentStatus === 'Cash on Delivery') || pendingUPI(o));

  function paymentText(o) {
    if (paid(o)) return 'UPI · Payment confirmed';
    if (o.payMethod === 'cod') return 'Cash on delivery';
    if (pendingUPI(o)) return o.status === 'Cancelled' ? 'UPI · Not confirmed' : 'UPI · Awaiting confirmation';
    return 'Payment needs review';
  }

  function dateText(value) {
    const date = new Date(value?.toMillis?.() ?? value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit'
    }) : '';
  }

  const esc = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
  const validId = id => /^NM(?:[A-Za-z0-9]{20}|[0-9]{8})$/.test(id);
  const contact = '<a href="tel:+919199857464">Contact the shop</a>';
  const validVpa = v => typeof v === 'string' && v.length <= 100 && /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(v);
  function upiUrl(vpa, order, uid) {
    if (!validVpa(vpa) || !validId(order.id) || !pendingUPI(order) || !canCancel(order,uid)
        || !Number.isFinite(order.total) || order.total <= 0 || order.total > 10000000) return '';
    // Share a single payload between the QR and mobile deep link.
    const ref = encodeURIComponent(order.id);
    return `upi://pay?pa=${encodeURIComponent(vpa)}&pn=Navya%20Medico&am=${order.total.toFixed(2)}&cu=INR&tn=${ref}&tr=${ref}`;
  }
  function receipt(o, uid, compact = false, vpa = '') {
    const url = upiUrl(vpa,o,uid);
    const cancel = canCancel(o, uid) && validId(o.id);
    const items = Array.isArray(o.items) ? o.items.filter(it => it && typeof it === 'object') : [];
    const lines = items.map(it => `<li>${esc(it.name)} × ${esc(it.qty)}
      <small>${esc(it.pack)} ${it.price != null ? '· ₹' + esc(it.price) + ' each' : ''}</small></li>`).join('');
    let note = '';
    if (o.payMethod === 'upi' && o.status === 'Cancelled')
      note = `If you sent money, ${contact} for a refund. Refunds are handled manually.`;
    else if (paid(o) && o.status === 'Placed')
      note = `${contact} to cancel a paid order and arrange a refund.`;
    else if (cancel && pendingUPI(o))
      note = `Already paid? ${contact} before cancelling. There is no automatic refund.`;
    return `<article class="order-receipt">
      <div class="order-heading"><strong>${esc(o.status)}</strong><b>₹${esc(o.total)}</b></div>
      ${compact ? '' : `<div class="order-number">${esc(o.id)}</div>`}
      <div class="order-when">${o.store === 'wholesale' ? 'Wholesale' : 'Retail'} · ${esc(dateText(o.createdAt))}</div>
      <ul>${lines}</ul>
      <div class="order-payment">${paymentText(o)}</div>
      ${url ? `<div class="receipt-upi">
        <p>Pay only once. Check the payee and amount in your app. If already paid, wait for the shop to confirm.</p>
        <a href="${esc(url)}">Pay ₹${o.total.toFixed(2)} via UPI</a>
        <button type="button" data-show-qr aria-expanded="false">Show QR</button>
        <div class="receipt-qr" hidden></div>
        <small>${esc(vpa)} · Note ${esc(o.id)}</small>
      </div>` : ''}
      ${note ? `<div class="receipt-note">${note}</div>` : ''}
      ${cancel ? `<button type="button" data-cancel-order="${esc(o.id)}" data-method="${esc(o.payMethod)}">Cancel order</button>` : ''}
    </article>`;
  }

  function customer({db, channel, getUser, isActive, serverTime, el, ask, notify, getUpi = () => ''}) {
    const orders = db.collection('orders');
    const matches = (o, user) => o.userId === user.uid && o.store === channel;
    const waiting = 'Waiting for a secure connection…';
    const unavailable = 'Order not available for this account, or connection failed.';
    const noOrder = 'No order found with this ID. Please check and try again.';
    const fresh = snap => !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
    const subscriptions = new Map();

    // A closed panel or superseded lookup must never paint an old snapshot.
    function stop(panel) {
      const previous = subscriptions.get(panel);
      subscriptions.delete(panel);
      previous?.unsubscribe?.();
      el(panel).textContent = '';
    }
    function begin(panel, user) {
      stop(panel);
      const state = {current: () => isActive(user) && subscriptions.get(panel) === state};
      subscriptions.set(panel, state);
      return state;
    }

    function refreshPayments() {
      for (const state of subscriptions.values()) if (state.current()) state.paint?.();
    }
    function history() {
      const user = getUser();
      if (!isActive(user)) return;
      const panel = 'myOrdersList', box = el(panel), state = begin(panel, user);
      const lists = new Map(), listeners = new Map();
      let accessStop;
      state.unsubscribe = () => {
        accessStop?.();
        for (const listener of listeners.values()) listener.stop();
        listeners.clear();
      };
      state.paint = () => {
        if (!lists.has(channel)) return;
        const list = [...lists.values()].flat().sort((a,b) => (b.createdAt || 0) - (a.createdAt || 0));
        box.innerHTML = list.length ? list.map(o => receipt(o,user.uid,false,getUpi())).join('') :
          'No orders yet for this account.';
      };
      function subscribe(store) {
        if (listeners.has(store)) return;
        const sub = {};
        listeners.set(store,sub);
        const current = () => state.current() && listeners.get(store) === sub;
        const hide = message => {
          if (!current()) return;
          lists.delete(store);
          if (store === channel) box.textContent = message;
          else state.paint();
        };
        sub.stop = orders.where('store','==',store).where('userId','==',user.uid).onSnapshot(
          {includeMetadataChanges:true}, snap => {
            if (!current()) return;
            if (!fresh(snap)) { hide(waiting); return; }
            lists.set(store,snap.docs.map(d => ({...d.data(), id:d.id}))
              .filter(o => o.userId === user.uid && o.store === store));
            state.paint();
          }, () => hide('Could not load orders. Reopen My orders to retry.'));
      }
      state.includes = o => lists.get(o.store)?.some(row => row.id === o.id);
      box.textContent = 'Loading your orders…';
      subscribe(channel);
      // Only an approved password session may merge private orders into My orders.
      if (channel !== 'retail') return;
      function revoke() {
        if (!state.current()) return;
        const privateSub = listeners.get('wholesale');
        listeners.delete('wholesale');
        privateSub?.stop();
        if (lists.delete('wholesale')) state.paint();
      }
      user.getIdTokenResult().then(token => {
        if (!state.current() || token.signInProvider !== 'password') return;
        accessStop = db.collection('wholesale_access').doc(user.uid).onSnapshot(
          {includeMetadataChanges:true}, snap => {
            if (!state.current()) return;
            const a = fresh(snap) && snap.exists && snap.data();
            if (a?.approved === true && a.email === user.email) subscribe('wholesale');
            else revoke();
          }, revoke);
      }).catch(revoke);
    }

    async function watch(panel, value) {
      const user = getUser(), box = el(panel), id = value?.trim();
      if (!isActive(user)) return;
      const state = begin(panel, user);
      const compact = panel === 'ocActions';
      box.style.display = 'block';
      if (!validId(id)) { box.textContent = 'Enter a valid order ID.'; return; }
      const ref = orders.doc(id);
      const failed = () => { if (state.current()) { state.paint = null; box.textContent = unavailable; } };
      box.textContent = 'Checking order…';
      try {
        // Only subscribe to a typed tracking ID after checking the owner and store.
        if (!compact) {
          const doc = await ref.get({source:'server'});
          if (!state.current()) return;
          if (!doc.exists || !matches(doc.data(), user)) { box.textContent = noOrder; return; }
        }
        state.unsubscribe = ref.onSnapshot({includeMetadataChanges:true}, doc => {
          if (!state.current()) return;
          state.paint = null;
          if (!fresh(doc)) { box.textContent = waiting; return; }
          if (!doc.exists || !matches(doc.data(), user)) { box.textContent = noOrder; return; }
          const o = {...doc.data(), id};
          state.paint = () => { box.innerHTML = receipt(o, user.uid, compact, getUpi()); };
          state.paint();
          if (compact) {
            el('ocTitle').textContent = o.status === 'Placed' ? 'Order placed!' :
              o.status === 'Cancelled' ? 'Order cancelled' : 'Order update';
            el('ocTick').hidden = o.status !== 'Placed';
            el('ocNote').style.display = o.status === 'Placed' ? 'block' : 'none';
          }
        }, failed);
      } catch { failed(); }
    }

    // Read the current batch in the same transaction as the new request.
    // Only the shop's later order confirmation reserves inventory.
    async function place(order, user, matchesCart) {
      const catalogue = db.collection('navya_medico').doc(channel === 'retail' ? 'catalog' : 'wholesale_catalog');
      try {
        return await db.runTransaction(async tx => {
          const snapshot = await tx.get(catalogue);
          if (!isActive(user) || user.uid !== order.userId || order.store !== channel)
            throw Error('Session changed');
          const rows = snapshot.exists && snapshot.data().value;
          if (!Array.isArray(rows) || !matchesCart(rows)) return 'changed';
          tx.set(orders.doc(order.id),order);
          return 'saved';
        });
      } catch {
        return 'failed';
      }
    }

    const busy = new Set();
    async function cancel(event) {
      const button = event.target.closest('[data-cancel-order]');
      const user = getUser(), state = subscriptions.get(event.currentTarget.id);
      if (!button || !state?.current() || !isActive(user)) return;
      const id = button.dataset.cancelOrder;
      if (!validId(id) || busy.has(id)) return;
      const warning = button.dataset.method === 'upi' ? '\nIf you sent money, contact the shop first. Cancellation does not refund UPI.' : '';
      if (!ask('Cancel order ' + id + '?' + warning)) return;
      busy.add(id);
      button.disabled = true;
      try {
        await db.runTransaction(async tx => {
          const ref = orders.doc(id), doc = await tx.get(ref);
          const order = doc.exists && {...doc.data(), id};
          if (!state.current() || !order || !(state.includes ? state.includes(order) : matches(order,user))
              || !canCancel(order,user.uid))
            throw Error('Order or session changed');
          tx.update(ref, {status:'Cancelled', cancelledBy:'customer', cancelledAt:serverTime()});
        });
        if (state.current()) notify('Order cancelled.');
      } catch {
        if (state.current()) notify('Could not cancel. Check the latest status or contact the shop.',true);
      } finally {
        busy.delete(id);
        if (state.current()) button.disabled = false;
      }
    }
    function showQr(event) {
      const button = event.target.closest('[data-show-qr]');
      if (!button) return cancel(event);
      const state = subscriptions.get(event.currentTarget.id);
      if (!state?.current()) return;
      const container = button.parentElement, box = container.querySelector('.receipt-qr');
      box.hidden = !box.hidden;
      button.setAttribute('aria-expanded',String(!box.hidden));
      button.textContent = box.hidden ? 'Show QR' : 'Hide QR';
      box.textContent = '';
      if (box.hidden) return;
      try {
        const payload = container.querySelector('a').getAttribute('href');
        new QRCode(box,{text:payload,width:232,height:232,correctLevel:QRCode.CorrectLevel.M});
      } catch {
        box.textContent = 'QR unavailable. Use the UPI link or contact the shop.';
      }
    }
    for (const panel of ['ocActions','trackResult','myOrdersList']) el(panel)?.addEventListener('click',showQr);
    return {history, watch, stop, place, refreshPayments};
  }

  return {customer, validVpa, upiUrl, paid, canCancel, canConfirmPayment, paymentText, dateText, receipt};
})();
if (typeof module !== 'undefined') module.exports = ShopOrders;
