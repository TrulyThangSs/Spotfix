import { getOwnedSocialPost } from './forum.js';

const providers = ['x', 'facebook', 'instagram', 'youtube'];
const graphVersion = 'v27.0';
const graph = 'https://graph.facebook.com/' + graphVersion;
const MiB = 1024 * 1024;
const maxClip = 10 * MiB;
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const communityFormat = 'community-photo';
const communityScope = 'https://www.googleapis.com/auth/youtube.force-ssl';
const youtubePilot = env => String(env.YOUTUBE_COMMUNITY_POSTS) === 'true';
const canPostCommunity = scope => String(scope || '').split(/\s+/).some(s =>
  s === communityScope || s === 'https://www.googleapis.com/auth/youtube' || s === 'https://www.googleapis.com/auth/youtubepartner');
const textEncoder = new TextEncoder();
const sec = () => Math.floor(Date.now() / 1000);

class Problem extends Error {
  constructor(status, message, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class ProviderRejection extends Problem {}
const uncertainText = 'The destination may have accepted this upload. Check your account before sharing again.';
const disconnected = () => new Problem(409, 'Connect this account again to publish.', 'reconnect');

function json(body, status = 200) {
  return Response.json(body, {status, headers: {
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff'
  }});
}
function redirect(url) {
  return new Response(null, {status: 303, headers: {
    Location: String(url), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'
  }});
}
function encoded(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function decoded(input) {
  return Uint8Array.from(atob(input.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
function keyBytes(env) {
  try {
    const bytes = decoded(env.SOCIAL_TOKEN_KEY || '');
    return bytes.length === 32 ? bytes : null;
  } catch { return null; }
}
async function digest(value) {
  return crypto.subtle.digest('SHA-256', textEncoder.encode(value));
}
async function tokenBox(env, viewer, provider, value, unlock = false) {
  const key = await crypto.subtle.importKey('raw', keyBytes(env), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const parts = unlock ? value.split('.') : [];
  const iv = unlock ? decoded(parts[0]) : crypto.getRandomValues(new Uint8Array(12));
  const options = {name: 'AES-GCM', iv, additionalData: textEncoder.encode(viewer + '\n' + provider)};
  if (unlock) {
    const raw = await crypto.subtle.decrypt(options, key, decoded(parts[1]));
    return JSON.parse(new TextDecoder().decode(raw));
  }
  const bytes = await crypto.subtle.encrypt(options, key, textEncoder.encode(JSON.stringify(value)));
  return encoded(iv) + '.' + encoded(bytes);
}
function cfg(env, p) {
  if (p === 'x') return {
    id: env.X_CLIENT_ID, secret: env.X_CLIENT_SECRET, auth: 'https://x.com/i/oauth2/authorize',
    token: 'https://api.x.com/2/oauth2/token', scopes: 'tweet.read tweet.write users.read media.write offline.access'
  };
  if (p === 'youtube') return {
    id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET, auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token', scopes: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly'
  };
  return {
    id: env.META_APP_ID, secret: env.META_APP_SECRET, auth: 'https://www.facebook.com/' + graphVersion + '/dialog/oauth',
    token: graph + '/oauth/access_token', configId: p === 'facebook' ? env.FACEBOOK_CONFIG_ID : env.INSTAGRAM_CONFIG_ID,
    scopes: p === 'facebook' ? 'pages_show_list,pages_read_engagement,pages_manage_posts' :
      'pages_show_list,pages_read_engagement,instagram_basic,instagram_content_publish'
  };
}
function configured(env, p) {
  const c = cfg(env, p);
  const staging = p !== 'instagram' || (
    /^[a-f0-9]{32}$/i.test(env.SOCIAL_R2_ACCOUNT_ID || '') &&
    /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.SOCIAL_R2_BUCKET || '') &&
    env.SOCIAL_R2_ACCESS_KEY_ID && env.SOCIAL_R2_SECRET_ACCESS_KEY);
  return Boolean(keyBytes(env) && c.id && c.secret && staging);
}
function setParams(base, values) {
  const u = new URL(base);
  for (const [key,value] of Object.entries(values)) u.searchParams.set(key, value);
  return u;
}
function bearer(token) { return {Authorization: 'Bearer ' + token}; }
function record(db, sql, ...values) { return db.prepare(sql).bind(...values); }

// A structured 4xx response can reject a request definitively. A timeout, 5xx,
// or unreadable success response after a publish is an ambiguous external write.
async function remote(url, init = {}, forbiddenMessage = '') {
  let response;
  try {
    response = await fetch(url, {...init, redirect: 'error', signal: AbortSignal.timeout(25000)});
  } catch { throw new Problem(502, 'The publishing service could not be reached.'); }
  if (!response.ok) {
    if (response.status >= 400 && response.status < 500 && ![408,409,425].includes(response.status)) {
      let message = 'The destination rejected the upload. Check its media requirements and your account permissions.';
      let code = 'provider_rejected';
      if (response.status === 403 && forbiddenMessage) { message = forbiddenMessage; code = 'youtube_photo_denied'; }
      if (response.status === 401) { message = 'Your account authorization expired. Connect it again.'; code = 'reconnect'; }
      if (response.status === 429) { message = 'The destination reached its publishing limit. Try again later.'; code = 'rate_limited'; }
      throw new ProviderRejection(422, message, code);
    }
    throw new Problem(502, 'The publishing service could not confirm this request.');
  }
  try { return await response.json(); } catch { throw new Problem(502, 'The publishing service returned an unreadable receipt.'); }
}
function callbackUrl(origin, provider) { return origin + '/api/social/callback/' + provider; }
function callbackReturn(origin, post, p, status, message, format) {
  const url = new URL(uuid.test(post) ? '/forum/' : '/forum/connections/', origin);
  if (uuid.test(post)) url.searchParams.set('post', post);
  url.searchParams.set('social', p);
  url.searchParams.set('connection', status);
  if (format) url.searchParams.set('format',format);
  if (message) url.searchParams.set('message', message);
  return redirect(url);
}
async function startOAuth(request, env, viewer, p) {
  const url = new URL(request.url);
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  let sameRef = false;
  try { sameRef = new URL(request.headers.get('Referer')).origin === url.origin; } catch {}
  if (request.headers.get('Origin') !== url.origin && fetchSite !== 'same-origin' && !sameRef) {
    throw new Problem(403, 'Start the connection from the forum share menu.');
  }
  const c = cfg(env, p);
  const post = url.searchParams.get('post') || '';
  const photoGrant = p === 'youtube' && url.searchParams.get('format') === communityFormat;
  if (photoGrant && !youtubePilot(env)) throw new Problem(409,'Direct YouTube photo posts require a project in the Community posts pilot. You can finish on YouTube.','manual_photo');
  // Bind the requested permission to this single-use OAuth transaction. Old states still identify private-video consent.
  const state = (photoGrant ? 'photo.' : '') + encoded(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = encoded(crypto.getRandomValues(new Uint8Array(48)));
  await record(env.DB, 'INSERT OR REPLACE INTO social_oauth (viewer,provider,state_hash,verifier,post_id,expires_at) VALUES (?,?,?,?,?,?)',
    viewer, p, encoded(await digest(state)), verifier, uuid.test(post) ? post : '', sec() + 600).run();
  const destination = setParams(c.auth, {client_id: c.id, response_type: 'code', state, redirect_uri: callbackUrl(url.origin,p)});
  if (c.configId) destination.searchParams.set('config_id',c.configId);
  else destination.searchParams.set('scope',photoGrant ? communityScope : c.scopes);
  if (p === 'x' || p === 'youtube') {
    destination.searchParams.set('code_challenge_method','S256');
    destination.searchParams.set('code_challenge',encoded(await digest(verifier)));
    if (p === 'youtube') {
      destination.searchParams.set('access_type','offline');
      destination.searchParams.set('prompt','consent');
    }
  }
  return redirect(destination);
}

async function getGrant(env, p, params) {
  const c = cfg(env, p);
  if (p === 'facebook' || p === 'instagram') {
    return remote(setParams(c.token,{...params,client_id:c.id,client_secret:c.secret}));
  }
  const body = new URLSearchParams({...params,client_id:c.id});
  const headers = {};
  if (p === 'x') headers.Authorization = 'Basic ' + btoa(c.id + ':' + c.secret);
  else body.set('client_secret',c.secret);
  return remote(c.token,{method:'POST',headers,body});
}

async function metaTargets(p, token) {
  const isFacebook = p === 'facebook';
  const fields = isFacebook ? 'id,name,tasks,access_token' : 'id,instagram_business_account{id,username}';
  const result = [];
  let after = '';
  // Rebuild each cursor URL ourselves; access tokens and sign-in codes never follow a provider-returned host.
  for (let page = 0; page < 5; page++) {
    const params = {fields, limit:'100'};
    if (after) params.after = after;
    const data = await remote(setParams(graph + '/me/accounts',params),{headers:bearer(token)});
    for (const item of data.data || []) {
      if (isFacebook && /^\d+$/.test(item.id) && item.access_token &&
        item.tasks?.some(task => task === 'CREATE_CONTENT' || task === 'MANAGE' || task === 'PROFILE_PLUS_CREATE_CONTENT')) {
        result.push({id:item.id,name:String(item.name || 'Facebook Page').slice(0,150),token:item.access_token});
      } else if (!isFacebook) {
        const ig = item.instagram_business_account;
        if (ig && /^\d+$/.test(ig.id)) result.push({id:ig.id,name:ig.username ? '@' + ig.username : 'Instagram professional account'});
      }
    }
    if (!data.paging?.next || !data.paging.cursors?.after) break;
    after = data.paging.cursors.after;
  }
  if (!result.length) throw new Problem(422, isFacebook ?
    'Grant access to a Facebook Page on which you can publish.' :
    'Select a Facebook Page linked to an Instagram Business or Creator account.');
  return result;
}
async function saveConnection(env, viewer, p, data, expires, stateHash) {
  const box = await tokenBox(env, viewer, p, data);
  // Preserve a disconnect or a newer consent flow that arrived during the exchange.
  const put = await record(env.DB, `INSERT OR REPLACE INTO social_connections
    (viewer,provider,token_box,expires_at,refreshable,refresh_lock)
    SELECT ?,?,?,?,?,0 WHERE EXISTS (SELECT 1 FROM social_oauth
      WHERE viewer=? AND provider=? AND state_hash=? AND expires_at=0)`,
    viewer,p,box,expires,data.refresh ? 1 : 0,viewer,p,stateHash).run();
  if (!put.meta.changes) throw new Problem(409,'This connection changed during sign-in. Reopen the share menu.');
}
async function finishOAuth(request,env,viewer,p) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state') || '';
  if (!/^(?:photo\.)?[A-Za-z0-9_-]{43}$/.test(state)) throw new Problem(400, 'The account connection request is invalid.');
  const stateHash = encoded(await digest(state));
  const started = await record(env.DB, 'UPDATE social_oauth SET expires_at=0 WHERE viewer=? AND provider=? AND state_hash=? AND expires_at>? RETURNING verifier,post_id',
    viewer,p,stateHash,sec()).first();
  if (!started) throw new Problem(400,'This connection link expired or belongs to another account. Reopen the share menu.');
  const photoGrant = p === 'youtube' && state.startsWith('photo.');
  const done = (status,message) => callbackReturn(url.origin,started.post_id,p,status,message,
    p === 'youtube' ? (photoGrant ? communityFormat : 'video') : '');
  try {
    if (url.searchParams.has('error')) return done('cancelled');
    const code = url.searchParams.get('code');
    if (!code || code.length > 4096) return done('error','The service did not return an authorization code.');
    const args = {code,redirect_uri:callbackUrl(url.origin,p)};
    if (p === 'x' || p === 'youtube') Object.assign(args,{grant_type:'authorization_code',code_verifier:started.verifier});
    let grant = await getGrant(env,p,args);
    if (!grant.access_token) throw disconnected();
    let targets = [], label, accountId = '';
    if (p === 'facebook' || p === 'instagram') {
      grant = await getGrant(env,p,{grant_type:'fb_exchange_token',fb_exchange_token:grant.access_token});
      if (!grant.access_token) throw disconnected();
      targets = await metaTargets(p,grant.access_token);
      label = targets.length === 1 ? targets[0].name : (p === 'facebook' ? 'Connected Pages' : 'Connected Instagram accounts');
    } else if (p === 'x') {
      const account = await remote('https://api.x.com/2/users/me',{headers:bearer(grant.access_token)});
      if (!account.data?.id || !account.data?.username) throw disconnected();
      accountId = String(account.data.id);
      label = '@' + account.data.username;
    } else {
      const channels = await remote('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',{headers:bearer(grant.access_token)});
      const channel = channels.items?.[0];
      if (!channel?.id || channels.items.length !== 1) throw new Problem(422,'Choose a single Google account or Brand Account with a YouTube channel.');
      accountId = String(channel.id);
      label = String(channel.snippet?.title || 'Connected YouTube channel').slice(0,150);
    }
    const expires = sec() + (Number(grant.expires_in) || 3600);
    const data = {token:grant.access_token,refresh:grant.refresh_token || '',targets,label,accountId};
    if (p === 'youtube') {
      data.scope = grant.scope ?? (photoGrant ? communityScope : cfg(env,p).scopes);
      if (photoGrant && !canPostCommunity(data.scope)) throw new Problem(422,'Photo-post permission was declined. You can still post the JPEG on YouTube.');
    }
    await saveConnection(env,viewer,p,data,expires,stateHash);
    return done('connected');
  } catch (error) {
    return done('error', error instanceof Problem ? error.message : 'The connection could not be saved. Connect again.');
  } finally {
    await record(env.DB,'DELETE FROM social_oauth WHERE viewer=? AND provider=? AND state_hash=? AND expires_at=0',viewer,p,stateHash).run();
  }
}

async function connectionStatus(env,viewer) {
  const entries = await record(env.DB,'SELECT provider,token_box,expires_at,refreshable FROM social_connections WHERE viewer=?',viewer).all();
  const result = {};
  for (const p of providers) {
    const configuredHere = configured(env,p);
    const item = result[p] = {configured:configuredHere,connected:false,targets:[]};
    if (p === 'youtube' && youtubePilot(env)) item.communityPostsEnabled = true;
    const row = entries.results.find(v => v.provider === p);
    if (!configuredHere || !row || (!row.refreshable && row.expires_at <= sec() + 15)) continue;
    try {
      const conn = await tokenBox(env,viewer,p,row.token_box,true);
      item.connected = true;
      item.label = conn.label;
      if (conn.accountId) item.accountId = conn.accountId;
      if (item.communityPostsEnabled) item.communityPostsAuthorized = canPostCommunity(conn.scope);
      item.targets = conn.targets.map(({id,name}) => ({id,name}));
    } catch { /* A rotated key requires a new connection. */ }
  }
  return json({providers:result});
}
async function getConnection(env,viewer,p) {
  const current = await record(env.DB,'SELECT * FROM social_connections WHERE viewer=? AND provider=?', viewer,p).first();
  if (!current) throw disconnected();
  let data;
  try { data = await tokenBox(env,viewer,p,current.token_box,true); } catch { throw disconnected(); }
  if (current.expires_at > sec() + 45) return data;
  if (!data.refresh) throw disconnected();
  const lock = sec() + 60;
  const held = await record(env.DB,'UPDATE social_connections SET refresh_lock=? WHERE viewer=? AND provider=? AND token_box=? AND refresh_lock<?',
    lock,viewer,p,current.token_box,sec()).run();
  if (!held.meta.changes) throw new Problem(409,'This account connection is refreshing. Try again shortly.','in_progress');
  try {
    const renewed = await getGrant(env,p,{grant_type:'refresh_token',refresh_token:data.refresh});
    if (!renewed.access_token) throw disconnected();
    const fresh = {...data,token:renewed.access_token,refresh:renewed.refresh_token || data.refresh};
    if (p === 'youtube' && typeof renewed.scope === 'string') fresh.scope = renewed.scope;
    const box = await tokenBox(env,viewer,p,fresh);
    // An explicit disconnect or a newer sign-in must win against an in-flight refresh.
    const saved = await record(env.DB,'UPDATE social_connections SET token_box=?,expires_at=?,refresh_lock=0 WHERE viewer=? AND provider=? AND token_box=? AND refresh_lock=?',
      box,sec() + (Number(renewed.expires_in) || 3600),viewer,p,current.token_box,lock).run();
    if (!saved.meta.changes) throw disconnected();
    return fresh;
  } catch (error) {
    if (error instanceof ProviderRejection && error.code !== 'rate_limited') {
      await record(env.DB,'DELETE FROM social_connections WHERE viewer=? AND provider=? AND token_box=? AND refresh_lock=?',viewer,p,current.token_box,lock).run();
      throw disconnected();
    }
    await record(env.DB,'UPDATE social_connections SET refresh_lock=0 WHERE viewer=? AND provider=? AND token_box=? AND refresh_lock=?',viewer,p,current.token_box,lock).run();
    throw error;
  }
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
async function hmac(key, value) {
  const signer = await crypto.subtle.importKey('raw', key, {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  return crypto.subtle.sign('HMAC', signer, textEncoder.encode(value));
}
const uriPart = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// The Instagram crawler gets a short-lived GET capability for this one staged JPEG.
// It cannot reach the forum bucket or use the same URL to upload or list objects.
async function stagingURL(env, method, jobId, seconds) {
  const stamp = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+/, '');
  const day = stamp.slice(0,8);
  const host = env.SOCIAL_R2_ACCOUNT_ID + '.r2.cloudflarestorage.com';
  const path = '/' + env.SOCIAL_R2_BUCKET + '/social-exports/' + jobId + '.jpg';
  const scope = day + '/auto/s3/aws4_request';
  const params = {
    'X-Amz-Algorithm':'AWS4-HMAC-SHA256', 'X-Amz-Credential':env.SOCIAL_R2_ACCESS_KEY_ID + '/' + scope,
    'X-Amz-Date':stamp, 'X-Amz-Expires':String(seconds), 'X-Amz-SignedHeaders':'host'
  };
  const query = Object.keys(params).sort().map(k => uriPart(k) + '=' + uriPart(params[k])).join('&');
  const canonical = [method,path,query,'host:' + host + '\n','host','UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256',stamp,scope,hex(await digest(canonical))].join('\n');
  let key = textEncoder.encode('AWS4' + env.SOCIAL_R2_SECRET_ACCESS_KEY);
  for (const value of [day,'auto','s3','aws4_request']) key = await hmac(key,value);
  const signature = hex(await hmac(key,toSign));
  return 'https://' + host + path + '?' + query + '&X-Amz-Signature=' + signature;
}
async function stagePhoto(env,id,photo) {
  const result = await fetch(await stagingURL(env,'PUT',id,180),{
    method:'PUT',body:photo,headers:{'Content-Type':'image/jpeg'},redirect:'error',signal:AbortSignal.timeout(20000)
  });
  if (!result.ok) throw new Problem(502,'Instagram photo staging is unavailable. Check the media bucket configuration.');
  return stagingURL(env,'GET',id,3600);
}
async function removeStage(env,id) {
  try {
    await fetch(await stagingURL(env,'DELETE',id,180),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(5000)});
  } catch { /* The operator's one-day lifecycle rule removes any missed temporary copy. */ }
}
async function postPhoto(env,key) {
  const file = await env.BUCKET.get(key);
  if (!file) throw new Problem(404,'The original forum photo is unavailable.');
  if (!file.size || file.size > 5 * MiB) throw new Problem(413,'This photo is too large for direct publishing.');
  const bytes = await new Response(file.body).arrayBuffer();
  return new Blob([bytes],{type:'image/jpeg'});
}
async function readUpload(req) {
  const type = req.headers.get('Content-Type') || '';
  if (!/^multipart\/form-data\s*;/i.test(type)) throw new Problem(415,'Upload a multipart share request.');
  const limit = maxClip + 65536;
  if (Number(req.headers.get('Content-Length')) > limit) throw new Problem(413,'The upload exceeds 10 MiB.');
  const reader = req.body?.getReader();
  if (!reader) throw new Problem(400,'Missing upload.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Problem(413,'The upload exceeds 10 MiB.');
      }
      chunks.push(chunk.value);
    }
    return await new Response(new Blob(chunks),{headers:{'Content-Type':type}}).formData();
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem(400,'The upload could not be read.');
  } finally { reader.releaseLock(); }
}
async function validateClip(file) {
  if (!(file instanceof Blob) || !file.size || file.size > maxClip) throw new Problem(400,'Attach a photo clip smaller than 10 MiB.');
  const mime = file.type.split(';')[0].trim();
  const head = new Uint8Array(await file.slice(0,12).arrayBuffer());
  const webm = mime === 'video/webm' && hex(head.slice(0,4)) === '1a45dfa3';
  const mp4 = mime === 'video/mp4' && String.fromCharCode(...head.slice(4,8)) === 'ftyp';
  if (!webm && !mp4) throw new Problem(415,'YouTube requires a WebM or MP4 clip.');
  return file.slice(0,file.size,mime);
}
const metaForm = (url,token,values) => remote(url,{method:'POST',headers:bearer(token),body:new URLSearchParams(values)});
const jsonPost = (url,token,values) => remote(url,{method:'POST',headers:{...bearer(token),'Content-Type':'application/json'},body:JSON.stringify(values)});

async function claimPublication(env, values) {
  const {viewer,p,postId,targetId,requestId,caption} = values;
  const hash = encoded(await digest(caption));
  await record(env.DB,'INSERT OR IGNORE INTO social_publications (id,viewer,provider,post_id,target,request_id,caption_hash,state,updated) VALUES (?,?,?,?,?,?,?,\'ready\',?)',
    crypto.randomUUID(),viewer,p,postId,targetId,requestId,hash,sec()).run();
  const byRequest = await record(env.DB,'SELECT * FROM social_publications WHERE viewer=? AND provider=? AND request_id=?',viewer,p,requestId).first();
  if (byRequest && (byRequest.post_id !== postId || byRequest.target !== targetId)) {
    throw new Problem(409,'This sharing request belongs to another destination. Reopen the share menu.');
  }
  const row = byRequest || await record(env.DB,'SELECT * FROM social_publications WHERE viewer=? AND provider=? AND post_id=? AND target=?',viewer,p,postId,targetId).first();
  if (!row) throw new Problem(409,'A sharing request just changed. Retry this share.');
  if (row.state !== 'failed' && row.caption_hash !== hash) throw new Problem(409,'A share already exists for this post and destination. Check the destination account.','existing');
  if (row.state === 'published') return {receipt:{published:true,id:row.receipt_id,url:row.receipt_url || undefined}};
  if (row.state === 'uncertain' || (row.state === 'sending' && row.updated < sec() - 90)) throw new Problem(409,uncertainText,'uncertain');
  const lease = crypto.randomUUID();
  // A single holder may prepare or resume this job. Once external publishing starts it can never be reclaimed.
  const claimed = await record(env.DB,
    "UPDATE social_publications SET state='preparing',lease=?,updated=?,request_id=?,caption_hash=? WHERE id=? AND (state IN ('ready','processing','failed') OR (state='preparing' AND updated<?))",
    lease,sec(),requestId,hash,row.id,sec()-90).run();
  if (!claimed.meta.changes) throw new Problem(409,'Another publish request is in progress. Check again shortly.','in_progress');
  return {job:{...row,lease}};
}
async function changeState(env,job,state,container,receipt) {
  const result = await record(env.DB,'UPDATE social_publications SET state=?,updated=?,container_id=?,receipt_id=?,receipt_url=? WHERE id=? AND lease=?',
    state,sec(),container || '',receipt?.id || '',receipt?.url || '',job.id,job.lease).run();
  if (!result.meta.changes) throw new Problem(409,'Another request is handling this share.','in_progress');
}
function acceptedId(id) {
  if (typeof id !== 'string' || !/^[\w-]{1,200}$/.test(id)) throw new Problem(502,'The service did not confirm a post ID.');
  return id;
}
async function deliver(env,p,conn,target,values,job) {
  const {caption,photoKey,clip} = values;
  let sending = false;
  let container = job.container_id;
  async function beforePublish() {
    await changeState(env,job,'sending',container);
    sending = true;
  }
  try {
    let id, url;
    if (p === 'x') {
      const body = new FormData();
      body.set('media',await postPhoto(env,photoKey),'report.jpg');
      body.set('media_category','tweet_image');
      body.set('media_type','image/jpeg');
      const media = await remote('https://api.x.com/2/media/upload',{method:'POST',headers:bearer(conn.token),body});
      const photoId = acceptedId(media.data?.id);
      await beforePublish();
      const result = await jsonPost('https://api.x.com/2/tweets',conn.token,{text:caption,media:{media_ids:[photoId]}});
      id = acceptedId(result.data?.id);
      url = 'https://x.com/i/web/status/' + id;
    } else if (p === 'facebook') {
      const body = new FormData();
      body.set('source',await postPhoto(env,photoKey),'report.jpg');
      body.set('caption',caption);
      body.set('published','true');
      await beforePublish();
      const result = await remote(graph + '/' + target.id + '/photos',{method:'POST',headers:bearer(target.token),body});
      id = acceptedId(result.id);
      url = 'https://www.facebook.com/photo/?fbid=' + id;
    } else if (p === 'instagram') {
      if (!container) {
        const mediaURL = await stagePhoto(env,job.id,await postPhoto(env,photoKey));
        const result = await metaForm(graph + '/' + target.id + '/media',conn.token,{image_url:mediaURL,caption});
        container = acceptedId(result.id);
        await changeState(env,job,'preparing',container);
      }
      const progress = await remote(setParams(graph + '/' + container,{fields:'status_code'}),{headers:bearer(conn.token)});
      if (progress.status_code === 'IN_PROGRESS') {
        await changeState(env,job,'processing',container);
        return json({published:false,code:'processing',error:'Instagram is preparing your photo. Check again shortly.',retryAfter:60},202);
      }
      if (progress.status_code === 'PUBLISHED') {
        // A publication we did not receive a receipt for must never be issued again.
        sending = true;
        throw new Problem(409,uncertainText,'uncertain');
      }
      if (progress.status_code !== 'FINISHED') {
        throw new Problem(422,'Instagram could not prepare this image. Check the JPEG aspect ratio and reconnect if needed.');
      }
      await beforePublish();
      const result = await metaForm(graph + '/' + target.id + '/media_publish',conn.token,{creation_id:container});
      id = acceptedId(result.id);
    } else if (values.communityPhoto) {
      const denied = 'YouTube declined the photo. Check that the app is in the Community posts pilot and that this channel can create posts. You can also finish on YouTube.';
      const uploadURL = setParams('https://www.googleapis.com/upload/youtube/v3/posts/image',{channelId:conn.accountId,uploadType:'media'});
      const upload = await remote(uploadURL,{
        method:'POST',headers:{...bearer(conn.token),'Content-Type':'image/jpeg'},body:await postPhoto(env,photoKey)
      },denied);
      if (typeof upload.imageUploadToken !== 'string' || !upload.imageUploadToken) {
        throw new Problem(502,'YouTube could not prepare this image. Try again or finish on YouTube.');
      }
      const postURL = setParams('https://www.googleapis.com/youtube/v3/posts',{part:'id,snippet,attachments'});
      const body = {snippet:{channelId:conn.accountId,textDisplay:caption},attachments:{imageAttachments:[{uploadToken:upload.imageUploadToken}]}};
      await beforePublish();
      const result = await remote(postURL,{method:'POST',headers:{...bearer(conn.token),'Content-Type':'application/json'},body:JSON.stringify(body)},denied);
      id = acceptedId(result.id);
      url = 'https://www.youtube.com/post/' + id;
    } else {
      const boundary = 'spotfix-' + crypto.randomUUID();
      const title = [...caption.replace(/[<>]/g,'').replace(/\s+/g,' ').trim()].slice(0,95).join('') || 'Neighborhood update';
      const meta = JSON.stringify({snippet:{title,description:caption.replace(/[<>]/g,''),categoryId:'22'},status:{privacyStatus:'private'}});
      const body = new Blob(['--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',meta,
        '\r\n--' + boundary + '\r\nContent-Type: ' + clip.type + '\r\n\r\n',clip,'\r\n--' + boundary + '--\r\n']);
      await beforePublish();
      const result = await remote('https://www.googleapis.com/upload/youtube/v3/videos?part=snippet%2Cstatus&uploadType=multipart&notifySubscribers=false',{
        method:'POST',headers:{...bearer(conn.token),'Content-Type':'multipart/related; boundary=' + boundary},body
      });
      if (['failed','rejected','deleted'].includes(result.status?.uploadStatus)) {
        throw new ProviderRejection(422,'YouTube rejected this clip. Review the channel and video format.','provider_rejected');
      }
      id = acceptedId(result.id);
      url = 'https://www.youtube.com/watch?v=' + id;
    }
    const receipt = {published:true,id,url};
    await changeState(env,job,'published',container,receipt);
    if (p === 'instagram') await removeStage(env,job.id);
    return json(receipt);
  } catch (error) {
    if (sending && !(error instanceof ProviderRejection)) {
      await changeState(env,job,'uncertain',container);
      throw new Problem(409,uncertainText,'uncertain');
    }
    await changeState(env,job,'failed','');
    if (p === 'instagram') await removeStage(env,job.id);
    throw error;
  }
}
async function publish(request,env,viewer,p) {
  const parts = await readUpload(request);
  const postId = parts.get('postId'), requestId = parts.get('requestId');
  if (!uuid.test(postId) || !uuid.test(requestId)) throw new Problem(400,'Open a saved forum post to share it.');
  const post = await getOwnedSocialPost(env,viewer,postId);
  if (!post) throw new Problem(404,'You can only publish photos from your own forum posts.');
  const rawCaption = parts.get('caption') ?? post.caption;
  if (typeof rawCaption !== 'string') throw new Problem(400,'Enter a caption.');
  const caption = rawCaption.trim();
  const max = p === 'x' ? 280 : 500;
  if (!caption || [...caption].length > max) throw new Problem(400,'Use between 1 and ' + max + ' characters in the caption.');
  const format = p === 'youtube' ? (parts.get('format') ?? 'video') : '';
  const communityPhoto = format === communityFormat;
  if (p === 'youtube' && ![communityFormat,'video'].includes(format)) throw new Problem(400,'Choose a YouTube sharing format.');
  if (communityPhoto && !youtubePilot(env)) throw new Problem(409,'This project is using manual YouTube photo posting. You can download the JPEG and finish on YouTube.','manual_photo');
  if (communityPhoto && parts.get('visibility') !== 'public') throw new Problem(400,'Review the public YouTube photo post before publishing.','public_review_required');
  const conn = await getConnection(env,viewer,p);
  if (communityPhoto && !canPostCommunity(conn.scope)) throw new Problem(409,'Authorize Community photo posts on your YouTube channel.','community_reconnect');
  if (communityPhoto && parts.get('targetId') !== conn.accountId) throw new Problem(409,'Your connected YouTube channel changed. Reopen Share and review the destination.','review_target');
  let target = null;
  if (p === 'facebook' || p === 'instagram') {
    const selected = parts.get('targetId') || (conn.targets.length === 1 ? conn.targets[0].id : '');
    target = conn.targets.find(item => item.id === selected);
    if (!target) throw new Problem(400,'Choose the account that should receive this post.','target_required');
  }
  const clip = format === 'video' ? await validateClip(parts.get('video')) : null;
  // Existing video receipts are keyed by the bare channel ID. Keep photo and video receipts independent across versions.
  const targetId = communityPhoto ? conn.accountId + ':community-photo' : (target?.id || conn.accountId);
  const values = {viewer,p,postId,targetId,requestId,caption,photoKey:post.photoKey,clip,communityPhoto};
  const {receipt,job} = await claimPublication(env,values);
  return receipt ? json(receipt) : deliver(env,p,conn,target,values,job);
}
export async function handleSocial(request,env,viewerId) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/social/')) return null;
  try {
    if (!viewerId) throw new Problem(401,'Sign in to manage social sharing.');
    if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) throw new Problem(403,'Open the share menu on this site.');
    if (url.pathname === '/api/social/status' && request.method === 'GET') return await connectionStatus(env,viewerId);
    const match = /^\/api\/social\/(connect|callback|publish|connections)\/(x|facebook|instagram|youtube)$/.exec(url.pathname);
    if (!match) throw new Problem(404,'Sharing action not found.');
    const [,action,p] = match;
    if (action === 'connections' && request.method === 'DELETE') {
      await env.DB.batch([
        record(env.DB,'DELETE FROM social_connections WHERE viewer=? AND provider=?',viewerId,p),
        record(env.DB,'DELETE FROM social_oauth WHERE viewer=? AND provider=?',viewerId,p)
      ]);
      return json({disconnected:true});
    }
    if (!configured(env,p)) throw new Problem(503,'Direct publishing is not configured for this destination. Use the share or download options.','unconfigured');
    if (action === 'connect' && request.method === 'GET') return await startOAuth(request,env,viewerId,p);
    if (action === 'callback' && request.method === 'GET') return await finishOAuth(request,env,viewerId,p);
    if (action === 'publish' && request.method === 'POST') return await publish(request,env,viewerId,p);
    throw new Problem(405,'This sharing action does not accept that method.');
  } catch (error) {
    if (error instanceof Problem) return json({error:error.message,code:error.code || undefined},error.status);
    return json({error:'The sharing service is temporarily unavailable. Check your destination before trying again.'},503);
  }
}
