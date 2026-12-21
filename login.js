(() => {
  'use strict';
  const auth = firebase.auth();
  const $ = id => document.getElementById(id);
  const destination = location.search === '?next=wholesale' ? 'wholesale-access.html'
    : location.search === '?next=retail' ? 'retail.html' : 'dashboard.html';
  let stage = 'login', busy = false, leaving = false;
  let nextEmail = 0;
  let identity = null, version = 0;

  function message(text, type = 'error') {
    $('message').textContent = text;
    $('message').className = 'message ' + type;
  }
  function lock(on) {
    busy = on;
    for (const id of ['switchLink','submitBtn','forgotBtn','googleBtn','checkEmail','resendEmail','retryAccount','exitSession'])
      $(id).disabled = on;
  }
  function show(next) {
    stage = next;
    const u = auth.currentUser;
    const email = next === 'login' || next === 'signup';
    const create = next === 'signup';
    $('password').value = '';
    $('authForm').hidden = !email;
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
    $('submitBtn').textContent = create ? 'Create account' : 'Login';
    $('switchLabel').textContent = create ? 'Already registered?' : 'New to Navya Medico?';
    $('switchLink').textContent = create ? 'Login' : 'Create account';
    const copy = {
      retry: ['Check your account','Reconnect and try again, or sign out to use another account.'],
      login: ['Welcome back','Sign in to shop and see your orders.'],
      signup: ['Create your account','Verify your email before you shop.'],
      verifyEmail: ['Verify your email','Check the inbox for ' + u?.email + '.']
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
      $('email').value = '';
      nextEmail = 0;
      show('login');
      return;
    }
    if (refresh) {
      try { await user.reload(); }
      catch { if (current()) show('retry'); return; }
    }
    if (!current()) return;
    if (!user.email) return show('retry');
    if (!user.emailVerified) return show('verifyEmail');
    const verified = await ShopAccess.token(user,true).catch(() => null);
    if (!current()) return;
    if (!verified) return show('retry');
    leaving = true;
    location.replace(destination + (location.hash === '#orders' ? '#orders' : ''));
  }

  function describe(error) {
    switch (error?.code) {
      case 'auth/too-many-requests': case 'auth/quota-exceeded':
        return 'Verification is temporarily limited. Wait and try again later.';
      case 'auth/network-request-failed':
        return 'Connection failed. Reconnect and try again.';
      case 'auth/credential-already-in-use': case 'auth/account-exists-with-different-credential':
        return 'This sign-in method belongs to another account. Sign in with your original account or contact the shop.';
      case 'auth/operation-not-allowed': case 'auth/unauthorized-domain':
        return 'This sign-in method is unavailable. Please contact the shop.';
      case 'auth/weak-password':
        return 'Choose a longer, unique password with upper and lower case letters, numbers and a symbol.';
      default:
        if (stage === 'signup') return 'Unable to complete registration. Try your original sign-in method or reset your password.';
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
      message(describe(err));
    } finally {
      $('password').value = '';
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
  $('switchLink').onclick = () => switchTo(stage === 'login' ? 'signup' : 'login');
  $('retryAccount').onclick = () => run(() => continueWith(auth.currentUser,true));
  $('exitSession').onclick = () => run(async () => {
    ++version;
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
    if (stage === 'signup' && !existing) {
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
