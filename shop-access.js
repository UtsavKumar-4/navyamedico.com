// A UI gate only. Firestore independently checks the signed token for every read and write.
const ShopAccess = (() => {
  const complete = user => !!user?.email && user.emailVerified === true;
  async function token(user, refresh = false) {
    if (!complete(user)) return null;
    const result = await user.getIdTokenResult(refresh);
    const claims = result.claims;
    return claims.email_verified === true && claims.email === user.email &&
      ['password','google.com'].includes(result.signInProvider) ? result : null;
  }
  return {complete, token};
})();
if (typeof module !== 'undefined') module.exports = ShopAccess;
