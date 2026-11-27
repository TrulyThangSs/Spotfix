import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { route } from '../server/index.js';
import { completedMember } from './member-fixture.mjs';
import { localStorage } from '../scripts/local-storage.mjs';
import { socialEnvironment } from '../server/connection-settings.js';

const origin = 'https://local.example';
const migrations = fileURLToPath(new URL('../drizzle', import.meta.url));
async function fixture(t, overrides = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'spotfix-settings-'));
  const store = await localStorage(folder, migrations);
  t.after(async () => { store.database.close(); await rm(folder, {recursive: true, force: true}); });
  const env = {...store, SOCIAL_TOKEN_KEY: btoa('a'.repeat(32)), ...overrides};
  const sessions = new Map(['alice', 'bob'].map(who => [who, completedMember(store.database, who)]));
  const call = (path, viewer = 'alice', method = 'GET', data, headers = {}) => route(new Request(origin + '/api/social/' + path, {
    method, headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: sessions.get(viewer) || '', ...headers},
    body: data === undefined ? undefined : JSON.stringify(data)
  }), env, null);
  const edit = (service, values, revision = '', viewer = 'alice') => call('settings/' + service, viewer, 'PUT', {revision, values});
  const overview = async (viewer = 'alice') => (await call('settings', viewer)).json();
  const providers = async (viewer = 'alice') => (await (await call('status', viewer)).json()).providers;
  return {env, database: store.database, call, edit, overview, providers};
}
const x = {X_CLIENT_ID: 'alice-client', X_CLIENT_SECRET: 'alice-secret'};

test('settings require an actual viewer, an exact origin, JSON and an encryption key', async t => {
  const {call, edit, database, env, overview} = await fixture(t);
  assert.equal((await call('settings', null)).status, 401);
  assert.equal((await call('settings/x', null, 'PUT', {revision: '', values: x})).status, 401);
  assert.equal((await call('settings/x', 'alice', 'PUT', {revision: '', values: x}, {Origin: 'https://different.example'})).status, 403);
  assert.equal((await call('settings/x', 'alice', 'PUT', {revision: '', values: x}, {'Content-Type': 'text/plain'})).status, 415);
  assert.equal((await edit('x', {X_CLIENT_ID: 'x-only'})).status, 400);
  assert.equal((await edit('x', {...x, GOOGLE_CLIENT_ID: 'another-group'})).status, 400);
  assert.equal((await edit('x', {...x, SOCIAL_TOKEN_KEY: 'anything'})).status, 400);
  assert.equal((await edit('x', {...x, X_CLIENT_ID: 'x'.repeat(9000)})).status, 413);
  env.SOCIAL_TOKEN_KEY = 'broken';
  assert.equal((await overview()).encryptionReady, false);
  assert.equal((await edit('x', x)).status, 503);
  assert.equal(database.prepare('SELECT count(*) n FROM social_app_settings').get().n, 0);
});

test('app credentials stay encrypted and scoped to the current viewer through the normal OAuth entry point', async t => {
  const {edit, call, providers, overview, database, env} = await fixture(t);
  assert.equal((await edit('x', x)).status, 200);
  const one = await overview();
  assert.equal(one.services.x.complete, true);
  assert.deepEqual(one.services.x.personalFields.sort(), ['X_CLIENT_ID', 'X_CLIENT_SECRET']);
  assert.ok(one.services.x.revision);
  assert.doesNotMatch(JSON.stringify(one), /alice-client|alice-secret/);
  const box = database.prepare('SELECT config_box FROM social_app_settings').get().config_box;
  assert.doesNotMatch(box, /alice-client|alice-secret/);
  const before = await providers();
  assert.equal(before.x.configured, true);
  assert.equal(before.x.connected, false);
  assert.equal((await providers('bob')).x.configured, false);
  assert.equal((await overview('bob')).services.x.revision, '');
  const started = await call('connect/x');
  const remote = new URL(started.headers.get('location'));
  assert.equal(started.status, 303);
  assert.equal(remote.hostname, 'x.com');
  assert.equal(remote.searchParams.get('client_id'), x.X_CLIENT_ID);
  assert.equal(remote.searchParams.get('redirect_uri'), origin + '/api/social/callback/x');
  assert.equal((await call('connect/x', 'bob')).status, 503);
  assert.equal(env.X_CLIENT_ID, undefined);
  const patched = await socialEnvironment(env, 'alice');
  assert.equal(patched.DB, env.DB);
  assert.equal(patched.BUCKET, env.BUCKET);
});

test('updates and removal revoke only affected grants and pending consent, retaining hosted defaults', async t => {
  const {edit, call, overview, database, env} = await fixture(t, {X_CLIENT_ID: 'default-id', X_CLIENT_SECRET: 'default-secret'});
  await edit('x', x);
  for (const [user, p] of [['alice','x'], ['bob','x'], ['alice','facebook']]) {
    database.prepare('INSERT INTO social_connections(viewer, provider, token_box, expires_at, refreshable) VALUES(?,?,?,3000000000,0)').run(user,p,'placeholder');
    database.prepare('INSERT INTO social_oauth VALUES(?,?,?,?,?,3000000000)').run(user,p,'hash','verifier','');
  }
  const revision = (await overview()).services.x.revision;
  assert.equal((await edit('x', {X_CLIENT_SECRET: 'wrong-revision'}, 'stale')).status, 409);
  assert.equal((await edit('x', {X_CLIENT_SECRET: 'alice-secret'}, revision)).status, 200);
  assert.equal(database.prepare("SELECT count(*) n FROM social_oauth WHERE viewer='alice' AND provider='x'").get().n, 1);
  const racers = await Promise.all(['fresh-one', 'fresh-two'].map(secret => edit('x', {X_CLIENT_SECRET: secret}, revision)));
  assert.deepEqual(racers.map(r => r.status).sort(), [200,409]);
  for (const table of ['social_connections', 'social_oauth']) {
    const rows = database.prepare('SELECT viewer, provider FROM ' + table + ' ORDER BY viewer').all();
    assert.deepEqual(rows.map(r => [r.viewer, r.provider]), [['alice','facebook'], ['bob','x']]);
  }
  assert.equal((await call('settings/x', 'alice', 'DELETE', {revision})).status, 409);
  const fresh = (await overview()).services.x.revision;
  await call('connect/x');
  assert.equal((await call('settings/x', 'alice', 'DELETE', {revision: fresh})).status, 200);
  assert.equal(database.prepare("SELECT count(*) n FROM social_oauth WHERE viewer='alice' AND provider='x'").get().n, 0);
  assert.equal((await socialEnvironment(env, 'alice')).X_CLIENT_SECRET, 'default-secret');
});

test('Meta credentials are shared only between the viewer’s Meta destinations and staging uses a fixed R2 host format', async t => {
  const {edit, providers, env} = await fixture(t, {FACEBOOK_CONFIG_ID: '456'});
  assert.equal((await edit('meta', {META_APP_ID: '1234', META_APP_SECRET: 'meta-secret'})).status, 200);
  assert.equal((await providers()).facebook.configured, true);
  assert.equal((await providers()).instagram.configured, false);
  assert.equal((await socialEnvironment(env, 'alice')).FACEBOOK_CONFIG_ID, '');
  const staging = {
    SOCIAL_R2_ACCOUNT_ID: 'f'.repeat(32), SOCIAL_R2_BUCKET: 'staging-only', SOCIAL_R2_ACCESS_KEY_ID: 'r2-id', SOCIAL_R2_SECRET_ACCESS_KEY: 'r2-secret'
  };
  assert.equal((await edit('staging', {...staging, SOCIAL_R2_ACCOUNT_ID: 'a.example.org'})).status, 400);
  assert.equal((await edit('staging', {...staging, SOCIAL_R2_BUCKET: 'bucket/../../elsewhere'})).status, 400);
  assert.equal((await edit('staging', staging)).status, 200);
  assert.equal((await providers()).instagram.configured, true);
  assert.equal((await providers('bob')).instagram.configured, false);
});

test('pilot approval can be enabled for one viewer using a hosted Google app, independent apps do not inherit host approval', async t => {
  const {edit, env, overview} = await fixture(t);
  assert.equal((await edit('youtube', {YOUTUBE_COMMUNITY_POSTS: true})).status, 400);
  Object.assign(env, {GOOGLE_CLIENT_ID: 'site-google', GOOGLE_CLIENT_SECRET: 'site-secret'});
  assert.equal((await edit('youtube', {YOUTUBE_COMMUNITY_POSTS: true})).status, 200);
  assert.equal((await overview()).communityPosts, true);
  assert.equal((await overview('bob')).communityPosts, false);
  assert.equal((await socialEnvironment(env, 'alice')).GOOGLE_CLIENT_ID, 'site-google');
  env.YOUTUBE_COMMUNITY_POSTS = 'true';
  assert.equal((await edit('youtube', {GOOGLE_CLIENT_ID: 'my-app', GOOGLE_CLIENT_SECRET: 'my-secret'},'', 'bob')).status, 200);
  assert.equal((await overview('bob')).communityPosts, false);
});

test('encrypted values cannot be reassigned to another viewer and a damaged box can be replaced', async t => {
  const {edit, database, env, overview} = await fixture(t, {X_CLIENT_ID: 'default', X_CLIENT_SECRET: 'host-secret'});
  await edit('x', x);
  database.prepare("UPDATE social_app_settings SET viewer='bob' WHERE viewer='alice'").run();
  const invalid = (await overview('bob')).services.x;
  assert.equal(invalid.needsReplacement, true);
  assert.equal(invalid.complete, false);
  assert.equal((await socialEnvironment(env, 'bob')).X_CLIENT_SECRET, '');
  assert.equal((await edit('x', {X_CLIENT_ID: 'bob-id', X_CLIENT_SECRET: 'bob-secret'}, invalid.revision, 'bob')).status, 200);
  assert.equal((await socialEnvironment(env, 'bob')).X_CLIENT_SECRET, 'bob-secret');
});
