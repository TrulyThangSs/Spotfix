const prefix = '/api/social/settings';
const groups = {
  meta: {
    required: ['META_APP_ID', 'META_APP_SECRET'],
    optional: ['FACEBOOK_CONFIG_ID', 'INSTAGRAM_CONFIG_ID'],
    providers: ['facebook', 'instagram']
  },
  staging: {
    required: ['SOCIAL_R2_ACCOUNT_ID', 'SOCIAL_R2_BUCKET', 'SOCIAL_R2_ACCESS_KEY_ID', 'SOCIAL_R2_SECRET_ACCESS_KEY'],
    optional: [], providers: ['instagram']
  },
  x: {required: ['X_CLIENT_ID', 'X_CLIENT_SECRET'], optional: [], providers: ['x']},
  youtube: {
    required: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], optional: ['YOUTUBE_COMMUNITY_POSTS'], providers: ['youtube']
  }
};
const rules = {
  META_APP_ID: /^\d{1,40}$/,
  FACEBOOK_CONFIG_ID: /^\d{1,40}$/,
  INSTAGRAM_CONFIG_ID: /^\d{1,40}$/,
  SOCIAL_R2_ACCOUNT_ID: /^[a-fA-F0-9]{32}$/,
  SOCIAL_R2_BUCKET: /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/
};
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const accessHeaders = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'};
const json = (value, status = 200) => Response.json(value, {status, headers: accessHeaders});
const allFields = group => [...group.required, ...group.optional];
const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);

class SettingsError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function invalid(message) { throw new SettingsError(400, message); }
function conflict() { throw new SettingsError(409, 'These settings changed in another window. Reload before saving again.'); }

function fromBase64(value) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
function asBase64(value) {
  return btoa(String.fromCharCode(...new Uint8Array(value)));
}
async function encryptionKey(env) {
  try {
    const bytes = fromBase64(env.SOCIAL_TOKEN_KEY || '');
    if (bytes.length === 32) return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } catch { /* The host must configure its persistent 32-byte encryption key. */ }
  return null;
}
function cipherParams(iv, viewer, service) {
  return {name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify(['social-app-settings:v1', viewer, service]))};
}
async function seal(key, viewer, service, values) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(cipherParams(iv, viewer, service), key, encoder.encode(JSON.stringify(values)));
  return asBase64(iv) + '.' + asBase64(cipher);
}
async function open(key, viewer, row) {
  const [iv, cipher] = row.config_box.split('.');
  const bytes = await crypto.subtle.decrypt(cipherParams(fromBase64(iv), viewer, row.service), key, fromBase64(cipher));
  return JSON.parse(decoder.decode(bytes));
}
async function currentSettings(env, viewer) {
  const [key, {results}] = await Promise.all([
    encryptionKey(env),
    stmt(env.DB, 'SELECT service, revision, config_box FROM social_app_settings WHERE viewer = ?', viewer).all()
  ]);
  const rows = new Map();
  const overrides = {};
  for (const row of results) {
    if (!Object.hasOwn(groups, row.service)) continue;
    const group = groups[row.service];
    let values = null;
    try { if (key) values = await open(key, viewer, row); } catch { /* Allow replacement or removal after key rotation. */ }
    rows.set(row.service, {revision: row.revision, values});
    if (!values || group.required.some(field => Object.hasOwn(values, field))) {
      // An independent app must never inherit a different app's login configuration or pilot approval.
      for (const field of allFields(group)) overrides[field] = '';
    }
    if (values) {
      for (const field of allFields(group)) {
        if (Object.hasOwn(values, field)) overrides[field] = values[field];
      }
    }
  }
  const descriptors = Object.fromEntries(Object.entries(overrides).map(([k, value]) => [k, {value, enumerable: true}]));
  return {key, rows, effective: Object.create(env, descriptors)};
}

// Bindings and site defaults live on the original env. Each request receives its own overlay.
export async function socialEnvironment(env, viewer) {
  return viewer ? (await currentSettings(env, viewer)).effective : env;
}
function overview(env, state) {
  const services = {};
  for (const [name, group] of Object.entries(groups)) {
    const row = state.rows.get(name);
    const values = row?.values || {};
    services[name] = {
      revision: row?.revision || '',
      needsReplacement: Boolean(row && !row.values),
      hostConfigured: group.required.every(k => Boolean(env[k])),
      personalFields: allFields(group).filter(k => Boolean(values[k])),
      complete: group.required.every(k => Boolean(state.effective[k]))
    };
  }
  return {encryptionReady: Boolean(state.key), services, communityPosts: state.effective.YOUTUBE_COMMUNITY_POSTS === 'true'};
}
async function payload(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
    throw new SettingsError(415, 'Send the settings as JSON.');
  }
  const limit = 8192;
  if (Number(request.headers.get('Content-Length')) > limit) throw new SettingsError(413, 'The settings exceed the size limit.');
  if (!request.body) invalid('Enter your app settings.');
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (value.length + length > limit) {
        await reader.cancel();
        throw new SettingsError(413, 'The settings exceed the size limit.');
      }
      bytes.set(value, length);
      length += value.length;
    }
  } finally { reader.releaseLock(); }
  let data;
  try { data = JSON.parse(decoder.decode(bytes.subarray(0, length))); } catch { invalid('Enter valid app settings.'); }
  if (!data || Array.isArray(data) || typeof data !== 'object' || typeof data.revision !== 'string') invalid('Refresh the settings page.');
  return data;
}
function changes(group, submitted) {
  if (!submitted || Array.isArray(submitted) || typeof submitted !== 'object') invalid('Enter your app settings.');
  const fields = allFields(group);
  const values = {};
  for (const [name, raw] of Object.entries(submitted)) {
    if (!fields.includes(name)) invalid('This setting is unavailable for the selected app.');
    if (name === 'YOUTUBE_COMMUNITY_POSTS') {
      if (typeof raw !== 'boolean') invalid('Choose whether to enable YouTube Community photo posts.');
      values[name] = String(raw);
    } else {
      if (typeof raw !== 'string') invalid('Use the value from your developer dashboard.');
      const v = raw.trim();
      if (!v && group.optional.includes(name)) { values[name] = ''; continue; }
      const rule = Object.hasOwn(rules, name) ? rules[name] : /^[!-~]{1,1024}$/;
      if (!rule.test(v)) invalid('Check the format of ' + name + ' in your developer dashboard.');
      values[name] = name === 'SOCIAL_R2_ACCOUNT_ID' ? v.toLowerCase() : v;
    }
  }
  if (!Object.keys(values).length) invalid('Enter at least one setting to save.');
  return values;
}
function revokeStatements(db, viewer, service, revision) {
  const providers = groups[service].providers;
  const selectors = providers.map(() => '?').join(',');
  const condition = ' WHERE viewer = ? AND provider IN (' + selectors + ') AND EXISTS ' +
    '(SELECT 1 FROM social_app_settings WHERE viewer = ? AND service = ? AND revision = ?)';
  return ['social_connections', 'social_oauth'].map(table =>
    stmt(db, 'DELETE FROM ' + table + condition, viewer, ...providers, viewer, service, revision));
}
async function update(env, viewer, service, state, data, remove) {
  const db = env.DB;
  const row = state.rows.get(service);
  if (data.revision !== (row?.revision || '')) conflict();
  if (remove) {
    if (!row) return json({saved: false});
    const batch = await db.batch([
      ...revokeStatements(db, viewer, service, row.revision),
      stmt(db, 'DELETE FROM social_app_settings WHERE viewer = ? AND service = ? AND revision = ?', viewer, service, row.revision)
    ]);
    if (!batch.at(-1).meta.changes) conflict();
    return json({saved: false});
  }
  if (!state.key) throw new SettingsError(503, 'The site owner must configure secure credential storage first.');
  const group = groups[service];
  const edit = changes(group, data.values);
  let previous = row?.values || {};
  const [appId, appSecret] = group.required;
  const previousId = previous[appId] || env[appId];
  if (service !== 'staging' && edit[appId] && previousId && edit[appId] !== previousId) {
    if (!edit[appSecret]) invalid('Enter the matching client secret when changing the app ID.');
    previous = {};
  }
  const values = {...previous, ...edit};
  const ownRequired = group.required.filter(k => values[k]);
  if (ownRequired.length !== group.required.length && (ownRequired.length || row && !row.values || !group.required.every(k => env[k]))) {
    invalid('Enter all required app credentials together.');
  }
  if (row?.values && Object.entries(edit).every(([k,v]) => row.values[k] === v)) return json({saved: true});
  const box = await seal(state.key, viewer, service, values);
  const revision = crypto.randomUUID();
  const save = row
    ? stmt(db, 'UPDATE social_app_settings SET config_box = ?, revision = ? WHERE viewer = ? AND service = ? AND revision = ?',
      box, revision, viewer, service, row.revision)
    : stmt(db, 'INSERT INTO social_app_settings(viewer, service, revision, config_box) VALUES(?, ?, ?, ?) ON CONFLICT(viewer, service) DO NOTHING',
      viewer, service, revision, box);
  const [result] = await db.batch([save, ...revokeStatements(db, viewer, service, revision)]);
  if (!result.meta.changes) conflict();
  return json({saved: true});
}
export async function handleConnectionSettings(request, env, viewer) {
  try {
    if (!viewer) return json({error: 'Sign in to manage publishing connections.'}, 401);
    const url = new URL(request.url);
    const service = url.pathname.slice(prefix.length + 1);
    if (url.pathname === prefix && request.method === 'GET') return json(overview(env, await currentSettings(env, viewer)));
    if (!Object.hasOwn(groups, service)) return json({error: 'Unknown connection settings.'}, 404);
    if (!['PUT', 'DELETE'].includes(request.method)) return json({error: 'Use a supported settings action.'}, 405);
    if (request.headers.get('Origin') !== url.origin) return json({error: 'Save your settings from the forum.'}, 403);
    const data = await payload(request);
    return await update(env, viewer, service, await currentSettings(env, viewer), data, request.method === 'DELETE');
  } catch (error) {
    if (error instanceof SettingsError) return json({error: error.message}, error.status);
    throw error;
  }
}
