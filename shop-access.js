// A UI gate only. Firestore independently checks the signed token for every read and write.
const ShopAccess = (() => {
  const validPhone = value => typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value);
  const complete = user => !!user?.email && user.emailVerified === true && validPhone(user.phoneNumber);
  async function token(user, refresh = false) {
    if (!complete(user)) return null;
    const result = await user.getIdTokenResult(refresh);
    const claims = result.claims;
    return claims.email_verified === true && claims.email === user.email &&
      claims.phone_number === user.phoneNumber ? result : null;
  }
  return {validPhone, complete, token};
})();
if (typeof module !== 'undefined') module.exports = ShopAccess;
