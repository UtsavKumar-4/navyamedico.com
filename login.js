(() => {
  'use strict';
  const auth = firebase.auth();
  const $ = id => document.getElementById(id);
  const destination = location.search === '?next=wholesale' ? 'wholesale-access.html'
    : location.search === '?next=retail' ? 'retail.html' : 'dashboard.html';
  let stage = 'login', busy = false, leaving = false;
  let captcha = null, pending = null, nextSms = 0, nextEmail = 0;
  let identity = null, version = 0;

  function message(text, type = 'error') {
    $('message').textContent = text;
    $('message').className = 'message ' + type;
  }
  function clearCaptcha() {
    captcha?.clear();
    captcha = null;
    $('captcha').textContent = '';
  }
  function lock(on) {
    busy = on;
    for (const id of ['emailTab','phoneTab','switchLink','submitBtn','forgotBtn','googleBtn','sendOtp',
      'mobile','smsConsent','verifyOtp','retryOtp','checkEmail','resendEmail','retryAccount','exitSession'])
      $(id).disabled = on;
  }
  function show(next) {
    stage = next;
    const u = auth.currentUser;
    const email = next === 'login' || next === 'signup' || next === 'linkEmail';
    const create = email && next !== 'login';
    const phone = next === 'phone';
    clearCaptcha();
    if (next !== 'code') pending = null;
    $('password').value = $('otp').value = '';
    $('methods').hidden = !!u || next === 'code';
    $('emailTab').classList.toggle('active', !phone);
    $('phoneTab').classList.toggle('active', phone);
    $('emailTab').setAttribute('aria-pressed',String(!phone));
    $('phoneTab').setAttribute('aria-pressed',String(phone));
    $('authForm').hidden = !email;
    $('phoneForm').hidden = !phone;
    $('codeForm').hidden = next !== 'code';
    $('verifyEmail').hidden = next !== 'verifyEmail';
    $('exitSession').hidden = !u;
    $('retryAccount').hidden = next !== 'retry';
    $('otherLogin').hidden = !!u || !email;
    $('forgotBtn').hidden = create;
    $('password').minLength = create ? 10 : 6;
    $('password').autocomplete = create ? 'new-password' : 'current-password';
    $('passwordHelp').textContent = create
      ? 'Use a unique password of at least 10 characters. Never reuse your email password.'
      : 'Use your Navya Medico password. Never enter your Gmail password here.';
    $('submitBtn').textContent = create ? (u ? 'Link email' : 'Create account') : 'Login';
    $('switchLabel').textContent = create ? 'Already registered?' : 'New to Navya Medico?';
    $('switchLink').textContent = create ? 'Login' : 'Create account';
    const copy = {
      retry: ['Check your account','Reconnect and try again, or sign out to use another account.'],
      login: ['Welcome back','Sign in to shop and see your orders.'],
      signup: ['Create your account','First verify your email, then your mobile number by OTP.'],
      linkEmail: ['Add an email','Your phone is verified. Link an email and verify it before shopping.'],
      verifyEmail: ['Verify your email','Check the inbox for ' + u?.email + '.'],
      phone: u ? ['Verify your phone','Link your mobile number to ' + u.email + '.']
        : ['Sign in by phone','New numbers start a new account. If you already have orders, sign in by email first to link your number.'],
      code: ['Enter your OTP','Sent to the number ending in ' + pending?.number.slice(-4) + '.']
    }[next];
    $('title').textContent = copy[0];
    $('subtitle').textContent = copy[1];
    message('');
  }

  async function continueWith(user, refresh = false) {
    const ticket = ++version;
    identity = user;
    const current = () => !leaving && ticket === version && auth.currentUser === user;
    if (!user) {
      $('mobile').value = $('email').value = '';
      nextEmail = 0;
      $('smsConsent').checked = false;
      show('login');
      return;
    }
    if (refresh) {
      try { await user.reload(); }
      catch { if (current()) show('retry'); return; }
    }
    if (!current()) return;
    if (!user.email) return show('linkEmail');
    if (!user.emailVerified) return show('verifyEmail');
    if (!user.phoneNumber) return show('phone');
    const verified = await ShopAccess.token(user,true).catch(() => null);
    if (!current()) return;
    if (!verified) return show('retry');
    leaving = true;
    clearCaptcha();
    location.replace(destination + (location.hash === '#orders' ? '#orders' : ''));
  }

  function describe(error) {
    switch (error?.code) {
      case 'auth/too-many-requests': case 'auth/quota-exceeded':
        return 'Verification is temporarily limited. Wait and try again later.';
      case 'auth/network-request-failed':
        return 'Connection failed. Reconnect and try again.';
      case 'auth/invalid-verification-code': case 'auth/missing-verification-code':
        return 'Check the six digits and try again.';
      case 'auth/code-expired': case 'auth/session-expired':
        return 'This code expired. Request a new one.';
      case 'auth/credential-already-in-use': case 'auth/account-exists-with-different-credential':
        return 'This sign-in method belongs to another account. Sign in with your original account or contact the shop.';
      case 'auth/operation-not-allowed': case 'auth/billing-not-enabled': case 'auth/unauthorized-domain':
        return 'This sign-in method is unavailable. Please contact the shop.';
      case 'auth/requires-recent-login':
        return 'Sign out and sign in again before linking your number.';
      case 'auth/weak-password':
        return 'Choose a longer, unique password with upper and lower case letters, numbers and a symbol.';
      default:
        if (stage === 'phone' || stage === 'code') return 'Phone verification failed. Check the number and try again.';
        if (stage === 'signup' || stage === 'linkEmail') return 'Unable to complete registration. Try your original sign-in method or reset your password.';
        return 'Unable to sign in. Check your details or reset your password.';
    }
  }
  async function run(task) {
    if (busy || leaving) return;
    lock(true);
    message('');
    try {
      await task();
    } catch (err) {
      clearCaptcha();
      message(describe(err));
    } finally {
      $('password').value = $('otp').value = '';
      if (!leaving && identity !== auth.currentUser) {
        try { await continueWith(auth.currentUser); }
        catch { message('Could not check your account. Reload and try again.'); }
      }
      if (!leaving) lock(false);
    }
  }
  function submit(id, action) {
    $(id).addEventListener('submit', event => {
      event.preventDefault();
      return run(action);
    });
  }
  const switchTo = next => { if (!busy && !auth.currentUser) show(next); };
  $('emailTab').onclick = () => switchTo('login');
  $('phoneTab').onclick = () => switchTo('phone');
  $('switchLink').onclick = () => switchTo(stage === 'login' ? 'signup' : 'login');
  $('retryAccount').onclick = () => run(() => continueWith(auth.currentUser,true));
  $('exitSession').onclick = () => run(async () => {
    ++version;
    pending = null;
    await auth.signOut();
    await continueWith(null);
  });
  function cooling(until) {
    const seconds = Math.ceil((until - Date.now())/1000);
    if (seconds > 0) message('Try again in ' + seconds + ' seconds.');
    return seconds > 0;
  }
  async function sendVerification() {
    const user = auth.currentUser;
    if (!user?.email || user.emailVerified || user !== identity || cooling(nextEmail)) return;
    nextEmail = Date.now() + 60000;
    try {
      await user.sendEmailVerification();
      message('Verification sent. Open the link and return here.', 'success');
    } catch {
      message('Could not send the verification link. Try again later.');
    }
  }
  submit('authForm', async () => {
    const email = $('email').value.trim(), password = $('password').value;
    const existing = auth.currentUser;
    if (stage === 'linkEmail' && existing && !existing.email && existing === identity) {
      const credential = firebase.auth.EmailAuthProvider.credential(email,password);
      await existing.linkWithCredential(credential);
    } else if (stage === 'signup' && !existing) {
      await auth.createUserWithEmailAndPassword(email,password);
    } else if (stage === 'login' && !existing) {
      await auth.signInWithEmailAndPassword(email,password);
    } else return;
    await continueWith(auth.currentUser);
    if (stage === 'verifyEmail') await sendVerification();
  });
  $('resendEmail').onclick = () => run(sendVerification);
  $('checkEmail').onclick = () => run(async () => {
    await continueWith(auth.currentUser,true);
    if (stage === 'verifyEmail') message('Email verification is still pending. Open the latest link and try again.');
  });
  $('googleBtn').onclick = () => run(async () => {
    if (auth.currentUser) return;
    await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    await continueWith(auth.currentUser);
  });
  $('forgotBtn').onclick = () => run(async () => {
    const email = $('email').value.trim();
    if (!email || !$('email').checkValidity()) return message('Please enter a valid email first.');
    try { await auth.sendPasswordResetEmail(email); }
    catch (err) {
      if (!['auth/user-not-found','auth/invalid-email'].includes(err.code)) return message('Could not request a reset. Try again later.');
    }
    message('If an account exists for this email, check its inbox for a reset link.', 'success');
  });

  submit('phoneForm', async () => {
    const user = auth.currentUser;
    if (stage !== 'phone' || user !== identity || (user && (!user.emailVerified || !user.email || user.phoneNumber))) return;
    const raw = $('mobile').value.replace(/[ ()-]/g,'');
    if (!/^(?:\+?91)?[6-9]\d{9}$/.test(raw)) return message('Enter a valid 10-digit Indian mobile number.');
    if (!$('smsConsent').checked) return message('Confirm SMS consent first.');
    if (cooling(nextSms)) return;
    const number = '+91' + raw.slice(-10);
    clearCaptcha();
    captcha = new firebase.auth.RecaptchaVerifier('captcha',{size:'invisible'});
    const provider = new firebase.auth.PhoneAuthProvider();
    const id = await provider.verifyPhoneNumber(number,captcha);
    if (auth.currentUser !== user) return;
    pending = {id, number, user};
    nextSms = Date.now() + 60000;
    show('code');
    $('otp').focus();
  });
  $('retryOtp').onclick = () => { if (!busy && pending) show('phone'); };
  submit('codeForm', async () => {
    const code = $('otp').value.trim();
    if (stage !== 'code' || !pending || pending.user !== auth.currentUser || !/^\d{6}$/.test(code))
      return message('Check your verification code or request a new one.');
    const credential = firebase.auth.PhoneAuthProvider.credential(pending.id,code);
    if (pending.user) {
      if (!pending.user.emailVerified || pending.user.phoneNumber) return message('Sign in again before linking.');
      await pending.user.linkWithCredential(credential);
    } else {
      await auth.signInWithCredential(credential);
    }
    pending = null;
    await continueWith(auth.currentUser,true);
  });

  let initialized = false;
  lock(true);
  auth.onAuthStateChanged(user => {
    if ((initialized && busy) || leaving) return;
    initialized = true;
    lock(false);
    return run(() => continueWith(user));
  }, () => {
    message('Authentication unavailable. Reload to try again.');
    lock(true);
  });
})();
