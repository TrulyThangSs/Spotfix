import { firebaseGoogleConfig, GoogleTokenError, verifyFirebaseGoogleCredential, verifyGoogleCredential } from './google-id.js';

const prefix = '/api/access/';
const day = 86400;
const challengeLifetime = 600;
const seconds = () => Math.floor(Date.now() / 1000);
const encoder = new TextEncoder();
const clientPattern = /^\d+(?:-[A-Za-z0-9_-]+)?\.apps\.googleusercontent\.com$/;
const validClient = id => typeof id === 'string' && id.length <= 255 && clientPattern.test(id);
const hostId = host => typeof host?.id === 'string' ? host.id : '';
const hostEmail = host => typeof host?.email === 'string' ? host.email.trim().toLowerCase() : '';
const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const privateHeaders = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', Vary: 'Cookie'};

class AccessError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function json(body, status = 200, cookies = []) {
  const response = Response.json(body, {status, headers: privateHeaders});
  for (const value of cookies) response.headers.append('Set-Cookie', value);
  return response;
}
function randomToken() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
async function hash(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
function cookieName(request, kind) {
  const url = new URL(request.url);
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return (local ? 'dev_' : '__Host-') + 'snap311_' + kind;
}
function cookie(request, kind, token, maxAge) {
  const name = cookieName(request, kind);
  return name + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (name.startsWith('__Host-') ? '; Secure' : '');
}
async function cookieHash(request, kind) {
  const name = cookieName(request, kind) + '=';
  const matches = (request.headers.get('Cookie') || '').split(';').map(piece => piece.trim()).filter(piece => piece.startsWith(name));
  const value = matches.length === 1 ? matches[0].slice(name.length) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? hash(value) : '';
}
function signInRequired() { throw new AccessError(401, 'Choose Google sign-in or guest access first.'); }
function challengeExpired() { throw new AccessError(401, 'Start Google sign-in again to get a new sign-in request.'); }
async function isOwner(env, host) {
  const expected = env.ACCESS_SETUP_OWNER_SHA256;
  const email = hostEmail(host);
  return Boolean(hostId(host) && email && typeof expected === 'string' && /^[0-9a-f]{64}$/i.test(expected) &&
    await hash(email) === expected.toLowerCase());
}
async function clientId(env) {
  if (env.GOOGLE_SIGN_IN_CLIENT_ID) return validClient(env.GOOGLE_SIGN_IN_CLIENT_ID) ? env.GOOGLE_SIGN_IN_CLIENT_ID : null;
  const row = await env.DB.prepare('SELECT client_id FROM access_login_config WHERE id=1').first();
  return validClient(row?.client_id) ? row.client_id : null;
}
async function requireProvider(env) {
  const firebase = firebaseGoogleConfig(env);
  const id = firebase ? 'firebase:' + firebase.projectId : await clientId(env);
  if (!id) throw new AccessError(503, 'The site owner needs to configure Google sign-in. Guest access is available.');
  return {id, firebase};
}
async function sessionByHash(env, host, sessionHash) {
  if (!sessionHash) return null;
  const row = await stmt(env.DB, `SELECT s.google_sub, s.guest_complete, s.report_reviewed, m.member_id, m.onboarding_complete, p.name, p.area
    FROM access_sessions s LEFT JOIN access_members m ON m.google_sub=s.google_sub
    LEFT JOIN forum_profiles p ON p.user_id=m.member_id WHERE s.token_hash=? AND s.host_id=? AND s.expires_at>?`,
  sessionHash, hostId(host), seconds()).first();
  if (!row || row.google_sub && !row.member_id) return null;
  const member = row.google_sub !== null;
  return {sessionHash, role: member ? 'member' : 'guest', memberId: member ? row.member_id : null,
    introStage: row.report_reviewed ? 'board' : 'report',
    complete: member ? Boolean(row.onboarding_complete && row.name) : Boolean(row.guest_complete),
    profile: member && row.name ? {name: row.name, area: row.area} : null};
}
export async function readAccess(request, env, host) {
  return sessionByHash(env, host, await cookieHash(request, 'session'));
}
async function status(env, host, session) {
  const firebase = firebaseGoogleConfig(env);
  const [id, owner] = await Promise.all([firebase ? null : clientId(env), isOwner(env, host)]);
  const completedMember = session?.role === 'member' && session.complete;
  return {role: session?.role || 'none', complete: session?.complete || false, profile: session?.profile || null,
    introStage: session && !session.complete ? session.introStage : null,
    accountKey: completedMember ? await hash('snap311-device-account:v1\n' + session.memberId) : null,
    canImportDeviceDrafts: Boolean(completedMember && owner && session.memberId === hostId(host)),
    googleClientId: id, firebaseGoogle: firebase, canConfigure: owner && !firebase && !env.GOOGLE_SIGN_IN_CLIENT_ID};
}
async function jsonBody(request, optional = false) {
  const limit = 16384;
  const tooLarge = () => new AccessError(413, 'The sign-in request is too large.');
  if (Number(request.headers.get('Content-Length')) > limit) throw tooLarge();
  if (!request.body && optional) return {};
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new AccessError(415, 'Send the form as JSON.');
  }
  if (!request.body) throw new AccessError(400, 'The form is empty.');
  const reader = request.body.getReader(), bytes = new Uint8Array(limit);
  let used = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      if (used + value.byteLength > limit) { await reader.cancel(); throw tooLarge(); }
      bytes.set(value, used); used += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  try {
    const data = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, used)));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Report malformed JSON without echoing a credential. */ }
  throw new AccessError(400, 'The form could not be read.');
}
function field(value, max, required) {
  if (typeof value !== 'string' || required && !value.trim() || [...value.trim()].length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new AccessError(400, required ? 'Choose a display name of 1 to 48 characters.' : 'Use at most 80 characters for your neighborhood.');
  }
  return value.trim();
}
async function startGuest(request, env, host) {
  const existing = await readAccess(request, env, host);
  if (existing?.role === 'member') throw new AccessError(409, 'Sign out of the Google account before switching to guest access.');
  if (existing) return json(await status(env, host, existing));
  const token = randomToken(), sessionHash = await hash(token), now = seconds();
  await env.DB.batch([
    stmt(env.DB, 'DELETE FROM access_sessions WHERE expires_at<=?', now),
    stmt(env.DB, 'INSERT INTO access_sessions(token_hash,host_id,expires_at) VALUES(?,?,?)', sessionHash, hostId(host), now + 7 * day)
  ]);
  const session = await sessionByHash(env, host, sessionHash);
  return json(await status(env, host, session), 200, [cookie(request, 'session', token, 7 * day)]);
}
async function challenge(request, env, host) {
  const {id} = await requireProvider(env), now = seconds();
  const token = randomToken(), nonce = randomToken();
  const [old, current] = await Promise.all([cookieHash(request, 'login'), hash(token)]);
  await env.DB.batch([
    stmt(env.DB, 'DELETE FROM access_login_challenges WHERE expires_at<=? OR (token_hash=? AND host_id=?)', now, old, hostId(host)),
    stmt(env.DB, 'INSERT INTO access_login_challenges(token_hash,host_id,client_id,nonce,expires_at) VALUES(?,?,?,?,?)',
      current, hostId(host), id, nonce, now + challengeLifetime)
  ]);
  return json({nonce}, 200, [cookie(request, 'login', token, challengeLifetime)]);
}
async function googleSignIn(request, env, host, input) {
  const [{id, firebase}, ticket, old] = await Promise.all([requireProvider(env), cookieHash(request, 'login'), cookieHash(request, 'session')]);
  const db = env.DB, outer = hostId(host);
  if (!ticket) challengeExpired();
  const pending = await stmt(db, 'SELECT nonce, expires_at FROM access_login_challenges WHERE token_hash=? AND host_id=? AND client_id=? AND expires_at>? AND claim IS NULL',
    ticket, outer, id, seconds()).first();
  if (!pending) challengeExpired();
  const identity = firebase
    ? await verifyFirebaseGoogleCredential(input.credential, firebase.projectId, pending.expires_at - challengeLifetime)
    : await verifyGoogleCredential(input.credential, id, pending.nonce);
  const token = randomToken(), sessionHash = await hash(token), now = seconds();
  const claim = crypto.randomUUID(), subject = identity.subject;
  const claimed = 'EXISTS (SELECT 1 FROM access_login_challenges WHERE token_hash=? AND claim=?)';
  const statements = [stmt(db, `UPDATE access_login_challenges SET claim=? WHERE token_hash=? AND host_id=? AND client_id=?
    AND nonce=? AND expires_at>? AND claim IS NULL`, claim, ticket, outer, id, pending.nonce, now)];
  // One verified Google subject can keep the old, independently authenticated hosting identity.
  // ON CONFLICT leaves any previous claim intact. Other Google accounts receive a separate profile ID.
  const insertMember = 'INSERT INTO access_members(google_sub,member_id) SELECT ?,? WHERE ' + claimed + ' ON CONFLICT DO NOTHING';
  if (outer && identity.verifiedEmail && identity.verifiedEmail === hostEmail(host)) {
    statements.push(stmt(db, insertMember, subject, outer, ticket, claim));
  }
  statements.push(stmt(db, insertMember, subject, 'google:' + crypto.randomUUID(), ticket, claim),
    stmt(db, 'INSERT INTO access_sessions(token_hash,host_id,google_sub,expires_at) SELECT ?,?,?,? WHERE ' + claimed,
      sessionHash, outer, subject, now + 30 * day, ticket, claim),
    stmt(db, 'DELETE FROM access_sessions WHERE token_hash=? AND host_id=? AND ' + claimed, old, outer, ticket, claim),
    stmt(db, 'DELETE FROM access_sessions WHERE expires_at<=?', now),
    stmt(db, 'DELETE FROM access_login_challenges WHERE token_hash=? AND claim=?', ticket, claim));
  const [result] = await db.batch(statements);
  if (!result.meta.changes) challengeExpired();
  const session = await sessionByHash(env, host, sessionHash);
  return json(await status(env, host, session), 200, [cookie(request, 'session', token, 30 * day), cookie(request, 'login', '', 0)]);
}
async function advance(request, env, host, input) {
  if (input.step !== 'report') throw new AccessError(400, 'Review the sample report to continue.');
  const session = await readAccess(request, env, host);
  if (!session) signInRequired();
  if (session.complete || session.introStage === 'board') return json(await status(env, host, session));
  await stmt(env.DB, 'UPDATE access_sessions SET report_reviewed=1 WHERE token_hash=? AND host_id=? AND expires_at>?',
    session.sessionHash, hostId(host), seconds()).run();
  const updated = await sessionByHash(env, host, session.sessionHash);
  if (!updated) signInRequired();
  return json(await status(env, host, updated));
}
async function complete(request, env, host, input) {
  const session = await readAccess(request, env, host);
  if (!session) signInRequired();
  if (session.complete) return json(await status(env, host, session));
  if (session.introStage !== 'board') throw new AccessError(409, 'Review the sample report before finishing the introduction.');
  const now = seconds(), db = env.DB, args = [session.sessionHash, hostId(host), now];
  if (session.role === 'guest') {
    await stmt(db, 'UPDATE access_sessions SET guest_complete=1 WHERE token_hash=? AND host_id=? AND expires_at>? AND google_sub IS NULL AND report_reviewed=1', ...args).run();
  } else {
    const name = field(input.name ?? session.profile?.name ?? '', 48, true);
    const area = field(input.area ?? session.profile?.area ?? '', 80, false);
    const memberSession = 'SELECT google_sub FROM access_sessions WHERE token_hash=? AND host_id=? AND expires_at>? AND report_reviewed=1';
    await db.batch([
      stmt(db, `INSERT INTO forum_profiles(user_id,name,area) SELECT member_id,?,? FROM access_members
        WHERE google_sub=(${memberSession}) AND (onboarding_complete=0 OR NOT EXISTS (SELECT 1 FROM forum_profiles WHERE user_id=member_id))
        ON CONFLICT(user_id) DO UPDATE SET name=excluded.name,area=excluded.area`, name, area, ...args),
      stmt(db, `UPDATE access_members SET onboarding_complete=1 WHERE google_sub=(${memberSession})`, ...args)
    ]);
  }
  const updated = await sessionByHash(env, host, session.sessionHash);
  if (!updated) signInRequired();
  return json(await status(env, host, updated));
}
async function signOut(request, env, host) {
  const [session, login] = await Promise.all([cookieHash(request, 'session'), cookieHash(request, 'login')]);
  await env.DB.batch([
    stmt(env.DB, 'DELETE FROM access_sessions WHERE token_hash=? AND host_id=?', session, hostId(host)),
    stmt(env.DB, 'DELETE FROM access_login_challenges WHERE token_hash=? AND host_id=?', login, hostId(host))
  ]);
  return json(await status(env, host, null), 200, [cookie(request, 'session', '', 0), cookie(request, 'login', '', 0)]);
}
async function configure(request, env, host, input) {
  if (!await isOwner(env, host)) throw new AccessError(403, 'Only the private site owner can configure Google sign-in.');
  if (env.GOOGLE_SIGN_IN_CLIENT_ID || firebaseGoogleConfig(env)) throw new AccessError(409, 'Google sign-in is managed in this site’s runtime settings.');
  const id = typeof input.clientId === 'string' ? input.clientId.trim() : '';
  if (!validClient(id)) throw new AccessError(400, 'Enter a Google Web client ID ending in .apps.googleusercontent.com.');
  await env.DB.batch([
    stmt(env.DB, 'DELETE FROM access_sessions WHERE google_sub IS NOT NULL AND EXISTS(SELECT 1 FROM access_login_config WHERE id=1 AND client_id<>?)', id),
    stmt(env.DB, 'DELETE FROM access_login_challenges WHERE client_id<>?', id),
    stmt(env.DB, 'INSERT INTO access_login_config(id,client_id) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET client_id=excluded.client_id', id)
  ]);
  return json(await status(env, host, await readAccess(request, env, host)));
}
const methods = {status:'GET', guest:'POST', challenge:'POST', google:'POST', advance:'POST', complete:'POST', signout:'POST', config:'PUT'};
export async function handleAccess(request, env, host) {
  const url = new URL(request.url), path = url.pathname.slice(prefix.length);
  try {
    if (!url.pathname.startsWith(prefix) || !Object.hasOwn(methods, path)) return json({error:'Unknown access route.'}, 404);
    if (methods[path] !== request.method) return json({error:'Use the access controls on this site.'}, 405);
    if (path === 'status') return json(await status(env, host, await readAccess(request, env, host)));
    if (request.headers.get('Origin') !== url.origin) throw new AccessError(403, 'Open Spotfix to change your sign-in or onboarding.');
    const body = await jsonBody(request, ['guest','signout','challenge','complete'].includes(path));
    switch (path) {
      case 'guest': return await startGuest(request, env, host);
      case 'challenge': return await challenge(request, env, host);
      case 'google': return await googleSignIn(request, env, host, body);
      case 'advance': return await advance(request, env, host, body);
      case 'complete': return await complete(request, env, host, body);
      case 'signout': return await signOut(request, env, host);
      case 'config': return await configure(request, env, host, body);
    }
  } catch (error) {
    if (error instanceof AccessError || error instanceof GoogleTokenError) return json({error:error.message}, error.status);
    return json({error:'Access could not be verified. Please try again.'}, 503);
  }
}
