// Google Identity Services signs ID tokens with keys from this fixed Google JWKS endpoint.
const jwksURL = 'https://www.googleapis.com/oauth2/v3/certs';
const signingAlgorithm = {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'};
const nowSeconds = () => Math.floor(Date.now() / 1000);
const decoder = new TextDecoder('utf-8', {fatal: true});
const encoder = new TextEncoder();
let cachedKeys = null;
let pendingKeys = null;

export class GoogleTokenError extends Error {
  constructor(status = 401) {
    super(status === 503 ? 'Google sign-in is temporarily unavailable. Try again.' :
      'Google could not verify this sign-in. Choose your account again.');
    this.status = status;
  }
}
function decodePart(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new GoogleTokenError();
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
async function loadKeys() {
  try {
    const response = await fetch(jwksURL, {redirect: 'error', signal: AbortSignal.timeout(6000)});
    if (!response.ok) throw new GoogleTokenError(503);
    const {keys} = await response.json();
    if (!Array.isArray(keys) || keys.length > 64) throw new GoogleTokenError(503);
    const usable = keys.filter(jwk => jwk && jwk.kty === 'RSA' && jwk.n && jwk.e && typeof jwk.kid === 'string' &&
      (!jwk.use || jwk.use === 'sig') && (!jwk.alg || jwk.alg === 'RS256'));
    if (!usable.length) throw new GoogleTokenError(503);
    const advertised = response.headers.get('Cache-Control')?.match(/(?:^|,)\s*max-age\s*=\s*(\d+)/i);
    const age = Number(response.headers.get('Age')) || 0;
    const ttl = Math.max(0, Math.min(86400, (advertised ? Number(advertised[1]) : 300) - age));
    const fetched = nowSeconds();
    return {keys: new Map(usable.map(key => [key.kid, key])), fetched, until: fetched + ttl};
  } catch {
    throw new GoogleTokenError(503);
  }
}
async function googleKey(kid) {
  const now = nowSeconds();
  if (!cachedKeys || cachedKeys.until <= now || (!cachedKeys.keys.has(kid) && cachedKeys.fetched + 60 <= now)) {
    pendingKeys ??= loadKeys().then(fresh => { cachedKeys = fresh; }).finally(() => { pendingKeys = null; });
    await pendingKeys;
  }
  const jwk = cachedKeys.keys.get(kid);
  if (!jwk) throw new GoogleTokenError();
  return crypto.subtle.importKey('jwk', jwk, signingAlgorithm, false, ['verify']);
}
export async function verifyGoogleCredential(token, clientId, nonce) {
  if (typeof token !== 'string' || token.length > 12288 || !clientId || !nonce) throw new GoogleTokenError();
  try {
    const parts = token.split('.');
    if (parts.length !== 3) throw new GoogleTokenError();
    const header = JSON.parse(decoder.decode(decodePart(parts[0])));
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 160 || header.crit) {
      throw new GoogleTokenError();
    }
    const claims = JSON.parse(decoder.decode(decodePart(parts[1])));
    const now = nowSeconds();
    const audience = claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId) && claims.azp === clientId);
    if (!audience || (claims.azp !== undefined && claims.azp !== clientId) ||
        !['https://accounts.google.com','accounts.google.com'].includes(claims.iss) || claims.nonce !== nonce ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= now || !Number.isSafeInteger(claims.iat) ||
        claims.iat <= 0 || claims.iat > now + 60 || claims.exp <= claims.iat ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now + 60)) ||
        typeof claims.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(claims.sub)) throw new GoogleTokenError();
    const key = await googleKey(header.kid);
    const valid = await crypto.subtle.verify(signingAlgorithm, key, decodePart(parts[2]), encoder.encode(parts[0] + '.' + parts[1]));
    if (!valid) throw new GoogleTokenError();
    return {
      subject: claims.sub,
      verifiedEmail: (claims.email_verified === true || claims.email_verified === 'true') && typeof claims.email === 'string'
        ? claims.email.trim().toLowerCase() : null
    };
  } catch (error) {
    if (error instanceof GoogleTokenError) throw error;
    throw new GoogleTokenError();
  }
}
