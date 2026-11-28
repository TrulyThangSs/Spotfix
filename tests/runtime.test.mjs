import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorker, route } from '../server/index.js';
import { readDocument } from '../scripts/documents.mjs';
import { completedMember } from './member-fixture.mjs';
import { localStorage } from '../scripts/local-storage.mjs';
import { localAssets } from '../scripts/local-assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), 'spotfix-forum-test-'));
  const store = await localStorage(folder, join(root, 'drizzle'));
  t.after(async () => { store.database.close(); await rm(folder, {recursive: true, force: true}); });
  return {...store, ASSETS: localAssets(join(root, 'dist'))};
}

const origin = 'https://preview.chatgpt.site';
const host = {id:'private-preview-owner', email:'owner@example.test'};

function call(env, path, cookie = '', options = {}) {
  return route(new Request(origin + path, {
    method: options.method || 'GET',
    headers: {Origin: origin, Cookie: cookie, ...options.headers},
    body: options.body
  }), env, host, readDocument);
}

test('the original landing page and its interactive cover work before any app session', async t => {
  const env = await fixture(t);
  for (const path of ['/', '/index.html', '/api/access/open?next=%2F%23issue-guide']) {
    const response = await call({...env, DB:undefined}, path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, /id="landing"/);
    assert.match(html, /Spot an issue\./);
    assert.match(html, /href="#card\/capture"/);
    assert.match(html, /href="\/reporter\/#drafts"/);
    assert.match(html, /href="\/reporter\/"/);
    assert.doesNotMatch(html, /id="workspace"|id="account-panel"|data-member-checking|src="\/app\.js"/);
  }
  for (const file of ['/landing.js', '/entry/landing-links.js', '/entry/session-actions.js', '/ui.js', '/icons.js',
    '/styles.css', '/field/guide.js', '/field/guide.css', '/art/ribbon.js', '/art/ribbon.webp', '/art/print-atlas.webp',
    '/art/ribbon-loop.webm', '/art/ribbon-loop.mp4', '/assets/photos/drain.webp', '/assets/map/downtown-card.webp']) {
    assert.equal((await call({...env, DB:undefined}, file, '', {method:'HEAD'})).status, 200, file);
  }
  const counts = env.database.prepare('SELECT COUNT(*) AS count FROM access_sessions').get();
  assert.equal(counts.count, 0);
});

test('old reporter, draft and example bookmarks keep their destination while cover links stay on the landing page', async () => {
  const script = await readFile(new URL('../dist/entry/landing-links.js', import.meta.url), 'utf8');
  for (const [hash, path] of [
    ['', null], ['#how-it-works', null], ['#issue-guide', null], ['#card/classify', null],
    ['#drafts', '/reporter/'], ['#report/saved-id', '/reporter/'], ['#demo/drain/ticket', '/reporter/'],
    ['#examples/thread/pothole', '/guest/']
  ]) {
    let destination = null;
    const location = {hash, search:'?from=board', replace: value => { destination = value; }};
    const handlers = {};
    runInNewContext(script, {location, window:{addEventListener:(key, handler) => { handlers[key] = handler; }},
      document:{documentElement:{setAttribute() {}, removeAttribute() {}}}});
    const expected = path ? path + location.search + hash : null;
    assert.equal(destination, expected, hash);
    destination = null;
    handlers.hashchange();
    assert.equal(destination, expected, hash);
  }
});

test('every app document serves only onboarding to a new visitor and a pending guest', async t => {
  const env = await fixture(t);
  const guest = await call(env, '/api/access/guest', '', {method:'POST'});
  const cookie = guest.headers.getSetCookie()[0].split(';')[0];
  for (const visitor of ['', cookie]) {
    for (const url of ['/reporter/', '/reporter/index.html', '/forum/', '/forum/?post=private-thread', '/forum/connections/',
      '/forum/index.html', '/forum/connections/index.html', '/guest/', '/api/access/open?next=%2Freporter%2F%23drafts']) {
      const response = await call(env, url, visitor);
      assert.equal(response.status, 200, url);
      assert.match(response.headers.get('Cache-Control'), /no-store/);
      const text = await response.text();
      assert.match(text, /id="account-panel"/, url);
      assert.doesNotMatch(text, /id="landing"|id="workspace"|id="board-root"|id="connections-root"|src="\/app.js"/, url);
    }
    for (const path of ['/api/forum/session', '/api/forum/posts', '/api/social/status', '/api/social/settings', '/app.js', '/storage.js']) {
      assert.equal((await call(env, path, visitor)).status, visitor ? 403 : 401, path);
    }
  }
  assert.equal((await call(env, '/api/access/open?next=https%3A%2F%2Foutside.example')).status, 404);
  assert.equal((await call(env, '/api/access/open?next=%2Fapi%2Fsocial%2Fstatus')).status, 404);
  const head = await call(env, '/forum/', cookie, {method:'HEAD'});
  assert.equal(await head.text(), '');
  const canonical = await call(env, '/forum?post=p', cookie);
  assert.equal(canonical.headers.get('Location'), origin + '/forum/?post=p');
  for (const alias of ['/report', '/reporter', '/report/']) {
    assert.equal((await call(env, alias + '?from=link')).headers.get('Location'), origin + '/reporter/?from=link');
  }
  assert.equal((await call(env, '/drafts')).headers.get('Location'), origin + '/reporter/#drafts');
  assert.equal((await call(env, '/api/access/open?next=%2Fdrafts%2Findex.html')).headers.get('Location'), origin + '/reporter/#drafts');
});

test('welcome allows the configured Firebase sign-in popup and keeps Google-only sign-in copy', async t => {
  const env = await fixture(t);
  const before = await call(env, '/reporter/');
  assert.doesNotMatch(before.headers.get('Content-Security-Policy'), /firebase|identitytoolkit/);
  env.FIREBASE_GOOGLE_CONFIG = JSON.stringify({
    projectId:'spotfix-test', apiKey:'AIza' + 'a'.repeat(35), appId:'1:123456789:web:abcdef'
  });
  const response = await call(env, '/reporter/');
  const policy = response.headers.get('Content-Security-Policy');
  assert.match(policy, /https:\/\/www\.gstatic\.com\/firebasejs\//);
  assert.match(policy, /https:\/\/spotfix-test\.firebaseapp\.com/);
  assert.match(policy, /https:\/\/identitytoolkit\.googleapis\.com/);
  assert.equal(response.headers.get('Cross-Origin-Opener-Policy'), 'same-origin-allow-popups');
  const html = await response.text();
  assert.match(html, /Continue with Google/);
  assert.doesNotMatch(html, /Continue with ChatGPT/);
});

test('a completed guest can read only the sample views and their assets', async t => {
  const env = await fixture(t);
  const guest = await call(env, '/api/access/guest', '', {method:'POST'});
  const cookie = guest.headers.getSetCookie()[0].split(';')[0];
  const opts = data => ({method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
  assert.equal((await call(env,'/api/access/advance',cookie,opts({step:'report'}))).status,200);
  assert.equal((await call(env,'/api/access/complete',cookie,opts({}))).status,200);
  assert.match(await (await call(env, '/', cookie)).text(), /id="landing"/);
  for (const url of ['/reporter/', '/forum/', '/forum/connections/', '/guest/', '/api/access/open?next=%2Fforum%2F%3Fpost%3Dsome-id']) {
    const html = await (await call(env, url, cookie)).text();
    assert.match(html, /guest-main/, url);
    assert.doesNotMatch(html, /id="landing"|id="board-root"|id="connections-root"/);
  }
  for (const url of ['/api/forum/posts', '/api/forum/posts/test/photo', '/api/social/settings', '/api/social/connect/x', '/app.js', '/vision/worker.js']) {
    const response = await call(env, url, cookie);
    assert.equal(response.status, 403, url);
    assert.equal((await response.json()).code, 'member_required');
  }
  assert.equal((await call(env, '/entry/guest.js', cookie)).status, 200);
  const photo = await call(env, '/assets/photos/drain.webp', cookie, {method:'HEAD'});
  assert.equal(photo.status, 200);
  assert.equal((await call(env, '/api/access/signout', cookie, opts({}))).status, 200);
  assert.match(await (await call(env, '/forum/', cookie)).text(), /id="account-panel"/);
});

test('a verified member gets the original reporter and forum, including byte ranges, only on the bound host identity', async t => {
  const env = await fixture(t);
  const cookie = completedMember(env.database, 'resident', {hostId:host.id});
  const worker = createWorker(readDocument);
  const dispatch = {'oai-authenticated-user-id':host.id, 'oai-authenticated-user-email':host.email};
  const outerOnly = await worker.fetch(new Request(origin + '/api/forum/session', {headers:dispatch}), env);
  assert.equal(outerOnly.status, 401);
  const member = await worker.fetch(new Request(origin + '/api/forum/session', {headers:{...dispatch,Cookie:cookie}}), env);
  assert.equal((await member.json()).profile.name, 'resident');
  const unsupported = await worker.fetch(new Request('https://elsewhere.example/api/forum/session', {headers:{...dispatch,Cookie:cookie}}), env);
  assert.equal(unsupported.status, 401);
  assert.match(await (await call(env, '/', cookie)).text(), /id="landing"/);
  const workspace = await (await call(env, '/reporter/', cookie)).text();
  assert.match(workspace, /id="workspace"/);
  assert.doesNotMatch(workspace, /id="landing"|id="account-panel"/);
  assert.match(await (await call(env, '/forum/', cookie)).text(), /id="board-root"/);
  assert.match(await (await call(env, '/forum/connections/', cookie)).text(), /id="connections-root"/);
  const range = await call(env, '/vision/ort-wasm-simd-threaded.wasm', cookie, {headers: {Range:'bytes=0-3'}});
  assert.equal(range.status, 206);
  assert.equal(await range.text(), '\x00asm');
  for (const path of ['/server/index.js', '/.openai/hosting.json', '/views/home.html', '/entry/guest.html', '/api/unknown']) {
    assert.equal((await call(env, path, cookie)).status, 404);
  }
});

test('disk-backed local storage reopens a profile and object after a restart', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'spotfix-forum-reopen-'));
  let store;
  try {
    store = await localStorage(folder, join(root, 'drizzle'));
    store.DB.prepare('INSERT INTO forum_profiles (user_id, name, area) VALUES (?, ?, ?)').bind('resident', 'Alex', 'Riverside').run();
    await store.BUCKET.put('forum/photos/example.jpg', new Uint8Array([5,11,23]));
    store.database.close(); store = null;
    store = await localStorage(folder, join(root, 'drizzle'));
    assert.equal(store.DB.prepare('SELECT name FROM forum_profiles WHERE user_id = ?').bind('resident').first('name'), 'Alex');
    const picture = await store.BUCKET.get('forum/photos/example.jpg');
    assert.deepEqual([...new Uint8Array(await picture.arrayBuffer())], [5,11,23]);
  } finally {store?.database.close(); await rm(folder, {recursive: true, force: true});}
});
