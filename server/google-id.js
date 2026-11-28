const googleKeysURL = 'https://www.googleapis.com/oauth2/v3/certs';
const firebaseKeysURL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const signingAlgorithm = {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'};
const nowSeconds = () => Math.floor(Date.now() / 1000);
const decoder = new TextDecoder('utf-8', {fatal: true});
const encoder = new TextEncoder();
const keySets = new Map();
const pendingKeySets = new Map();
const subjectPattern = /^[\x21-\x7e]{1,255}$/;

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
async function loadKeys(url) {
  try {
    const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(6000)});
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
async function signingKey(url, kid) {
  const now = nowSeconds();
  let cachedKeys = keySets.get(url);
  if (!cachedKeys || cachedKeys.until <= now || (!cachedKeys.keys.has(kid) && cachedKeys.fetched + 60 <= now)) {
    if (!pendingKeySets.has(url)) {
      pendingKeySets.set(url, loadKeys(url).then(fresh => {
        keySets.set(url, fresh);
        return fresh;
      }).finally(() => pendingKeySets.delete(url)));
    }
    cachedKeys = await pendingKeySets.get(url);
  }
  const jwk = cachedKeys.keys.get(kid);
  if (!jwk) throw new GoogleTokenError();
  return crypto.subtle.importKey('jwk', jwk, signingAlgorithm, false, ['verify']);
}
async function verifiedClaims(token, keyURL, validClaims) {
  if (typeof token !== 'string' || token.length > 12288) throw new GoogleTokenError();
  try {
    const parts = token.split('.');
    if (parts.length !== 3) throw new GoogleTokenError();
    const header = JSON.parse(decoder.decode(decodePart(parts[0])));
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 160 || header.crit) {
      throw new GoogleTokenError();
    }
    const claims = JSON.parse(decoder.decode(decodePart(parts[1])));
    const now = nowSeconds();
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= now || !Number.isSafeInteger(claims.iat) ||
        claims.iat <= 0 || claims.iat > now + 60 || claims.exp <= claims.iat ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now + 60)) ||
        typeof claims.sub !== 'string' || !subjectPattern.test(claims.sub) ||
        !validClaims(claims, now)) throw new GoogleTokenError();
    const key = await signingKey(keyURL, header.kid);
    const valid = await crypto.subtle.verify(signingAlgorithm, key, decodePart(parts[2]), encoder.encode(parts[0] + '.' + parts[1]));
    if (!valid) throw new GoogleTokenError();
    return claims;
  } catch (error) {
    if (error instanceof GoogleTokenError) throw error;
    throw new GoogleTokenError();
  }
}

function identity(claims, subject) {
  return {
    subject,
    verifiedEmail: (claims.email_verified === true || claims.email_verified === 'true') && typeof claims.email === 'string'
      ? claims.email.trim().toLowerCase() : null
  };
}

export async function verifyGoogleCredential(token, clientId, nonce) {
  if (!clientId || !nonce) throw new GoogleTokenError();
  const claims = await verifiedClaims(token, googleKeysURL, claims => {
    const audience = claims.aud === clientId ||
      (Array.isArray(claims.aud) && claims.aud.includes(clientId) && claims.azp === clientId);
    return audience && (claims.azp === undefined || claims.azp === clientId) &&
      ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) && claims.nonce === nonce;
  });
  return identity(claims, claims.sub);
}

export function firebaseGoogleConfig(env) {
  const value = env.FIREBASE_GOOGLE_CONFIG;
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const {projectId, apiKey, appId} = JSON.parse(value);
    if (typeof projectId !== 'string' || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
        typeof apiKey !== 'string' || !/^AIza[A-Za-z0-9_-]{35}$/.test(apiKey) ||
        typeof appId !== 'string' || !/^1:\d+:web:[a-zA-Z0-9]+$/.test(appId)) return null;
    return {projectId, apiKey, appId, authDomain: projectId + '.firebaseapp.com'};
  } catch { return null; }
}

export async function verifyFirebaseGoogleCredential(token, projectId, issuedAt) {
  const claims = await verifiedClaims(token, firebaseKeysURL, (claims, now) =>
    claims.aud === projectId && claims.iss === 'https://securetoken.google.com/' + projectId &&
    claims.firebase?.sign_in_provider === 'google.com' && !claims.firebase?.tenant &&
    Number.isSafeInteger(claims.auth_time) && claims.auth_time >= Math.max(issuedAt - 1, now - 300) &&
    claims.auth_time <= Math.min(claims.iat, now + 60));
  const subjects = claims.firebase.identities?.['google.com'];
  if (!Array.isArray(subjects) || subjects.length !== 1 || typeof subjects[0] !== 'string' ||
      !subjectPattern.test(subjects[0]) || subjects[0].startsWith('site:')) throw new GoogleTokenError();
  return identity(claims, subjects[0]);
}
