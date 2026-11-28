import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { localStorage } from '../scripts/local-storage.mjs';
import { handleAccess, readAccess } from '../server/access.js';

const origin = 'https://spotfix-qa.example';
const clientId = '123456789-examplewebclient.apps.googleusercontent.com';
const nextClient = '123456789-replacementclient.apps.googleusercontent.com';
const owner = {id:'host-owner', email:'Resident@Example.org'};
const viewer = {id:'host-viewer', email:'neighbor@example.org'};
const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const signing = generateKeyPairSync('rsa', {modulusLength:2048});
const publicKey = {...signing.publicKey.export({format:'jwk'}), kid:'test-key', alg:'RS256', use:'sig'};
const firebaseSigning = generateKeyPairSync('rsa', {modulusLength:2048});
const firebaseKey = {...firebaseSigning.publicKey.export({format:'jwk'}), kid:publicKey.kid, alg:'RS256', use:'sig'};
const firebaseConfig = {projectId:'spotfix-test', apiKey:'AIza' + 'a'.repeat(35), appId:'1:123456789:web:abcdef'};
const now = () => Math.floor(Date.now() / 1000);
const digest = value => createHash('sha256').update(value).digest('hex');

function token(nonce, fields = {}, header = {}) {
  const claims = {iss:'https://accounts.google.com', sub:'123456780000001', email:'resident@example.org', email_verified:true,
    aud:clientId, azp:clientId, nonce, iat:now(), exp:now()+3600, ...fields};
  return signedToken(claims, signing.privateKey, header);
}
function signedToken(claims, key, header = {}) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signed = encode({alg:'RS256',kid:publicKey.kid, ...header}) + '.' + encode(claims);
  return signed + '.' + sign('RSA-SHA256', Buffer.from(signed), key).toString('base64url');
}
function cookieValue(response, kind) {
  return response.headers.getSetCookie().map(value => value.split(';')[0]).find(value => value.startsWith('__Host-snap311_' + kind + '='));
}
async function fixture(t, options = {}) {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const keys = {
      'https://www.googleapis.com/oauth2/v3/certs': publicKey,
      'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com': firebaseKey
    };
    assert.ok(Object.hasOwn(keys, url));
    assert.equal(init.redirect, 'error');
    return Response.json({keys:[keys[url]]}, {headers:{'Cache-Control':'max-age=300'}});
  });
  const directory = await mkdtemp(join(tmpdir(), 'spotfix-access-test-'));
  const storage = await localStorage(directory, migrations);
  t.after(async () => { storage.database.close(); await rm(directory,{recursive:true,force:true}); });
  const env = {DB:storage.DB, GOOGLE_SIGN_IN_CLIENT_ID:clientId,
    ACCESS_SETUP_OWNER_SHA256:digest(owner.email.toLowerCase()), ...options};
  async function call(path, {host=owner, cookie='', body, headers={}, method}={}) {
    const verb = method || (path === 'status' ? 'GET' : path === 'config' ? 'PUT' : 'POST');
    const all = new Headers({Origin:origin,...headers});
    if (cookie) all.set('Cookie',cookie);
    if (body !== undefined && !all.has('Content-Type')) all.set('Content-Type','application/json');
    if (headers.Origin === null) all.delete('Origin');
    return handleAccess(new Request(origin+'/api/access/'+path,{method:verb,headers:all,
      body:body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))}),env,host);
  }
  async function issue(host=owner) {
    const response = await call('challenge',{host});
    assert.equal(response.status,200);
    const {nonce} = await response.json();
    return {nonce,cookie:cookieValue(response,'login')};
  }
  async function signIn(host=owner, claims={}, previous='') {
    const {nonce,cookie} = await issue(host);
    const res = await call('google',{host,cookie:[cookie,previous].filter(Boolean).join('; '),body:{credential:token(nonce,claims)}});
    assert.equal(res.status,200);
    return {state:await res.json(),cookie:cookieValue(res,'session')};
  }
  function internal(cookie,host=owner) {
    return readAccess(new Request(origin+'/anywhere',{headers:{Cookie:cookie}}),env,host);
  }
  async function advance(cookie, host=owner) {
    const result = await call('advance',{host,cookie,body:{step:'report'}});
    assert.equal(result.status,200);
    return result.json();
  }
  return {env, call, issue, signIn, internal, advance, db:storage.database};
}

test('only the trusted private site owner can register a public Google client and host settings take precedence',async t=>{
  const {call,env,db} = await fixture(t,{GOOGLE_SIGN_IN_CLIENT_ID:''});
  let s = await (await call('status')).json();
  assert.equal(s.googleClientId,null); assert.equal(s.canConfigure,true);
  assert.equal((await call('challenge')).status,503);
  for (const host of [null,{id:'some',email:null},viewer]) {
    assert.equal((await call('config',{host,body:{clientId,owner:owner.email}})).status,403);
  }
  assert.equal((await call('config',{body:{clientId:'https://example.test'}})).status,400);
  assert.equal((await call('config',{body:{clientId},headers:{Origin:'https://example.test'}})).status,403);
  let response = await call('config',{body:{clientId}});
  assert.equal(response.status,200); assert.equal((await response.json()).googleClientId,clientId);
  assert.equal(db.prepare('SELECT client_id FROM access_login_config').get().client_id,clientId);
  env.GOOGLE_SIGN_IN_CLIENT_ID=nextClient;
  s = await (await call('status')).json();
  assert.equal(s.googleClientId,nextClient); assert.equal(s.canConfigure,false);
  assert.equal((await call('config',{body:{clientId}})).status,409);
});

test('Firebase-managed Google sign-in needs only the Firebase web configuration and keeps the Google member', async t => {
  const {call, env, signIn, advance, issue, db} = await fixture(t);
  const member = await signIn(null);
  await advance(member.cookie, null);
  const complete = await call('complete', {host:null, cookie:member.cookie, body:{name:'Returning resident'}});
  const account = await complete.json();
  assert.equal(account.complete, true);
  env.GOOGLE_SIGN_IN_CLIENT_ID = '';
  env.FIREBASE_GOOGLE_CONFIG = JSON.stringify(firebaseConfig);
  const state = await (await call('status', {host:null})).json();
  assert.deepEqual(state.firebaseGoogle, {...firebaseConfig, authDomain:'spotfix-test.firebaseapp.com'});
  assert.equal(state.googleClientId, null);
  assert.equal((await call('status')).status, 200);
  assert.equal((await call('config', {body:{clientId}})).status, 409);

  const {cookie} = await issue(null);
  const firebase = {sign_in_provider:'google.com', identities:{'google.com':['123456780000001']}};
  const claims = {aud:firebaseConfig.projectId, iss:'https://securetoken.google.com/' + firebaseConfig.projectId,
    sub:'firebase-user-id', email:'resident@example.org', email_verified:true,
    auth_time:now(), iat:now(), exp:now()+3600, firebase};
  const attempt = (values, key = firebaseSigning.privateKey) => call('google', {
    host:null, cookie, body:{credential:signedToken({...claims,...values}, key)}
  });
  for (const values of [
    {aud:'another-project'}, {iss:'https://accounts.google.com'}, {auth_time:now()-20}, {auth_time:now()+90},
    {firebase:{...firebase, sign_in_provider:'password'}}, {firebase:{...firebase, tenant:'other'}},
    {firebase:{...firebase, identities:{'google.com':[]}}}
  ]) assert.equal((await attempt(values)).status, 401);
  assert.equal((await attempt({}, signing.privateKey)).status, 401);
  const responses = await Promise.all([attempt({}), attempt({})]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200,401]);
  const recovered = await responses.find(r => r.ok).json();
  assert.equal(recovered.accountKey, account.accountKey);
  assert.equal(recovered.profile.name, 'Returning resident');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM access_members').get().count, 1);
});

test('a guest must finish onboarding, stays read-only and is limited to this host identity and lifetime',async t=>{
  const {call,internal,advance,db} = await fixture(t);
  const start = await call('guest'); const signed = cookieValue(start,'session');
  assert.match(start.headers.get('set-cookie'),/HttpOnly/); assert.match(start.headers.get('set-cookie'),/Secure/);
  assert.match(start.headers.get('set-cookie'),/SameSite=Lax/); assert.match(start.headers.get('cache-control'),/no-store/);
  assert.equal((await start.json()).complete,false);
  const none = await call('complete',{host:viewer,cookie:signed,body:{role:'member',complete:true}});
  assert.equal(none.status,401);
  assert.equal((await call('complete',{cookie:signed})).status,409);
  assert.equal((await advance(signed)).introStage,'board');
  const done = await call('complete',{cookie:signed,body:{role:'member',memberId:'spoofed',complete:true}});
  assert.equal(done.status,200);
  const state = await done.json();
  assert.equal(state.role,'guest'); assert.equal(state.complete,true); assert.equal(state.profile,null);
  assert.equal(state.accountKey,null); assert.equal(state.canImportDeviceDrafts,false);
  assert.equal((await internal(signed)).memberId,null);
  assert.equal(await internal(signed,viewer),null); assert.equal(await internal(signed,null),null);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM forum_profiles').get().n,0);
  const out = await call('signout',{cookie:signed}); assert.equal(out.status,200);
  assert.equal((await internal(signed)),null);
  const publicGuest = cookieValue(await call('guest',{host:null}),'session');
  assert.equal((await internal(publicGuest,null)).role,'guest');
  assert.equal(await internal(publicGuest,owner),null);
  db.prepare('UPDATE access_sessions SET expires_at=0').run();
  assert.equal(await internal(publicGuest,null),null);
});

test('all access writes require same-origin requests and bound JSON sizes',async t=>{
  const {call} = await fixture(t);
  for (const action of ['guest','challenge','google','advance','complete','signout','config']) {
    assert.equal((await call(action,{body:{},headers:{Origin:'https://elsewhere.example'}})).status,403,action);
    assert.equal((await call(action,{body:{},headers:{Origin:null}})).status,403,action);
    assert.equal((await call(action,{body:{tooLarge:'x'.repeat(17000)}})).status,413,action);
    assert.equal((await call(action,{method:'GET'})).status,405,action);
  }
  assert.equal((await call('google',{body:'oops',headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal((await call('google',{body:'[]'})).status,400);
  assert.equal((await call('anything')).status,404);
});

test('Google JWT signature, claims, audience, presenter, expiry, nonce, browser and hosting identity are verified',async t=>{
  const {call,issue,db} = await fixture(t);
  const {nonce,cookie} = await issue();
  const credential = token(nonce);
  const goodBody = {credential};
  for (const otherCookie of ['',cookie+'; '+cookie]) assert.equal((await call('google',{cookie:otherCookie,body:goodBody})).status,401);
  assert.equal((await call('google',{cookie,host:viewer,body:goodBody})).status,401);
  const wrongSignature = credential.split('.');
  wrongSignature[2]=Buffer.alloc(256,34).toString('base64url');
  const bad = [wrongSignature.join('.'),token('incorrect-nonce'),token(nonce,{aud:nextClient}),
    token(nonce,{azp:nextClient}),token(nonce,{exp:now()-20}),token(nonce,{iat:now()+500}),
    token(nonce,{nbf:now()+500}),token(nonce,{iss:'https://issuer.example'}),token(nonce,{sub:''}),
    token(nonce,{aud:[clientId,nextClient],azp:undefined}),token(nonce,{}, {alg:'none'}),token(nonce,{}, {kid:'different-key'})];
  for (const value of bad) assert.equal((await call('google',{cookie,body:{credential:value}})).status,401);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM access_members').get().n,0);
  const race = await Promise.all([call('google',{cookie,body:goodBody}),call('google',{cookie,body:goodBody})]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,401]);
  assert.equal((await call('google',{cookie,body:goodBody})).status,401);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM access_sessions').get().n,1);
});

test('new Google member finishes onboarding once, keeps an account namespace across sessions and revokes the preceding guest',async t=>{
  const {call,signIn,internal,advance,db} = await fixture(t);
  const guest = cookieValue(await call('guest'),'session'); await advance(guest); await call('complete',{cookie:guest});
  const account = await signIn(owner,{sub:'new-account',email:'separate@gmail.com'},guest);
  assert.equal(await internal(guest),null);
  assert.equal(account.state.role,'member'); assert.equal(account.state.complete,false);
  assert.equal(account.state.accountKey,null); assert.equal(account.state.profile,null);
  assert.equal((await call('complete',{cookie:account.cookie,body:{name:'Too soon'}})).status,409);
  assert.equal((await advance(account.cookie)).introStage,'board');
  assert.equal((await call('complete',{cookie:account.cookie,body:{name:''}})).status,400);
  const first = await call('complete',{cookie:account.cookie,body:{name:' Streetwatch ',area:' Downtown '}});
  const completed = await first.json();
  assert.equal(first.status,200); assert.equal(completed.complete,true); assert.equal(completed.canImportDeviceDrafts,false);
  assert.deepEqual(completed.profile,{name:'Streetwatch',area:'Downtown'}); assert.match(completed.accountKey,/^[a-f\d]{64}$/);
  assert.equal((await call('guest',{cookie:account.cookie})).status,409);
  const repeated = await (await call('complete',{cookie:account.cookie,body:{name:'Replacement'}})).json();
  assert.equal(repeated.profile.name,'Streetwatch');
  const member = await internal(account.cookie);
  assert.notEqual(member.memberId,'new-account');
  assert.ok(!JSON.stringify(completed).includes(member.memberId)); assert.ok(!JSON.stringify(completed).includes('new-account'));
  const differentDevice = await signIn(owner,{sub:'new-account',email:'updated-address@gmail.com'});
  assert.equal(differentDevice.state.complete,true); assert.equal(differentDevice.state.accountKey,completed.accountKey);
  assert.equal(db.prepare('SELECT COUNT(*) as n FROM access_members').get().n,1);
  await call('signout',{cookie:account.cookie}); assert.equal(await internal(account.cookie),null);
  assert.ok(await internal(differentDevice.cookie));
});

test('matching verified owner preserves legacy posts, tour preference and device drafts without transferring them to another subject',async t=>{
  const {call,signIn,internal,advance,db} = await fixture(t);
  db.prepare('INSERT INTO forum_profiles(user_id,name,area,tour_done) VALUES(?,?,?,?)').run(owner.id,'Old name','Familiar neighborhood',1);
  db.prepare('INSERT INTO forum_posts(id,owner_id,request_id,caption,category,area,photo_digest,state,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run('previous-post',owner.id,'old-request','Original photo','other','','original','ready','2026-11-20');
  const first = await signIn();
  assert.equal(first.state.complete,false); assert.equal(first.state.profile.name,'Old name');
  await advance(first.cookie);
  const onboarded = await (await call('complete',{cookie:first.cookie,body:{name:'Updated name'}})).json();
  assert.equal(onboarded.canImportDeviceDrafts,true); assert.equal(onboarded.profile.area,'Familiar neighborhood');
  assert.equal((await internal(first.cookie)).memberId,owner.id);
  assert.equal(db.prepare('SELECT tour_done FROM forum_profiles WHERE user_id=?').get(owner.id).tour_done,1);
  assert.equal(db.prepare('SELECT owner_id FROM forum_posts').get().owner_id,owner.id);
  const second = await signIn(owner,{sub:'different-subject'});
  assert.equal(second.state.profile,null); assert.notEqual((await internal(second.cookie)).memberId,owner.id);
  await advance(second.cookie);
  const completed = await (await call('complete',{cookie:second.cookie,body:{name:'Other resident'}})).json();
  assert.equal(completed.canImportDeviceDrafts,false); assert.notEqual(completed.accountKey,onboarded.accountKey);
});

test('only a verified email can reserve a device-only legacy identity; separate sessions and changed clients stay isolated',async t=>{
  const {call,signIn,internal,advance} = await fixture(t,{GOOGLE_SIGN_IN_CLIENT_ID:''});
  await call('config',{body:{clientId}});
  const unverified = await signIn(owner,{sub:'unverified',email_verified:false});
  assert.notEqual((await internal(unverified.cookie)).memberId,owner.id);
  const member = await signIn(owner,{sub:'verified'});
  await advance(member.cookie);
  const done = await (await call('complete',{cookie:member.cookie,body:{name:'Owner'}})).json();
  assert.equal(done.canImportDeviceDrafts,true);
  const third = await signIn(viewer,{sub:'neighbor',email:viewer.email});
  await advance(third.cookie,viewer);
  const other = await (await call('complete',{host:viewer,cookie:third.cookie,body:{name:'Neighbor'}})).json();
  assert.equal(other.canImportDeviceDrafts,false);
  const guest = cookieValue(await call('guest'),'session');
  await call('config',{body:{clientId:nextClient}});
  assert.equal(await internal(member.cookie),null); assert.equal(await internal(third.cookie,viewer),null);
  assert.equal((await internal(guest)).role,'guest');
});

test('intro step order survives reload and retries, and cannot advance a different browser or hosting identity', async t=>{
  const {call,advance,signIn}=await fixture(t);
  const anonymous=await call('advance',{body:{step:'report'}});
  assert.equal(anonymous.status,401);
  const first = cookieValue(await call('guest'),'session');
  const other = cookieValue(await call('guest'),'session');
  const load = async cookie => (await call('status',{cookie})).json();
  assert.equal((await load(first)).introStage,'report');
  assert.equal((await call('advance',{cookie:first,body:{step:'board'}})).status,400);
  assert.equal((await call('advance',{host:viewer,cookie:first,body:{step:'report'}})).status,401);
  assert.equal((await call('complete',{cookie:first,body:{introStage:'board'}})).status,409);
  const visited=await advance(first);
  assert.equal(visited.complete,false); assert.equal(visited.introStage,'board');
  assert.deepEqual(await advance(first),visited); assert.deepEqual(await load(first),visited);
  assert.equal((await load(other)).introStage,'report');
  assert.equal((await call('complete',{cookie:other})).status,409);
  const finished=await (await call('complete',{cookie:first})).json();
  assert.equal(finished.complete,true); assert.equal(finished.introStage,null);
  assert.deepEqual(await advance(first),finished);
  assert.deepEqual(await (await call('complete',{cookie:first})).json(),finished);
  const google=await signIn(owner,{},first);
  assert.equal(google.state.introStage,'report'); assert.equal(google.state.complete,false);
  assert.equal((await load(first)).role,'none');
});
