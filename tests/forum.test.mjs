import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { getOwnedSocialPost, handleForum } from '../server/forum.js';

const schema = readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8');
const origin = 'https://neighborhood.example';
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//' +
  '2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAADAAQDASIAAhEBAxEB/8QA' +
  'FQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCIBqQ//9k=',
  'base64'
);

function setup(t) {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  sql.exec(schema);
  t.after(() => sql.close());
  const DB = {
    prepare(query) {
      const statement = sql.prepare(query);
      return {
        bind(...args) {
          return {
            first: () => statement.get(...args) || null,
            all: () => ({ results: statement.all(...args) }),
            run: () => ({ meta: { changes: statement.run(...args).changes } })
          };
        }
      };
    },
    batch(statements) {
      sql.exec('BEGIN');
      try { const result = statements.map(s => s.run()); sql.exec('COMMIT'); return result; }
      catch (error) { sql.exec('ROLLBACK'); throw error; }
    }
  };
  const files = new Map();
  const BUCKET = {
    put(key, bytes) { files.set(key, new Uint8Array(bytes)); },
    get(key) { const value = files.get(key); return value ? { size: value.length, body: new Blob([value]).stream() } : null; },
    head(key) { const value = files.get(key); return value ? { size: value.length } : null; },
    delete(key) { files.delete(key); }
  };
  const env = { DB, BUCKET };
  function api(path, viewer, method = 'GET', payload, customHeaders = {}) {
    let body = payload;
    const headers = { Origin: origin, ...customHeaders };
    if (payload !== undefined && !(payload instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(payload);
    }
    const request = new Request(origin + '/api/forum/' + path, { method, body, headers });
    return handleForum(request, env, viewer);
  }
  const profile = (user, name) => api('profile', user, 'PUT', { name, area: 'Riverside' });
  return { sql, env, files, api, profile };
}

function upload(key, options = {}) {
  const form = new FormData();
  form.set('photo', new Blob([options.bytes || jpeg], { type: options.type || 'image/jpeg' }), 'street.jpg');
  form.set('caption', options.caption || 'Water collects in the pavement by the crossing.');
  form.set('category', options.category || 'pothole');
  form.set('area', 'Riverside');
  form.set('requestId', key);
  return form;
}

test('trusted identity gates the forum and onboarding stores only the selected profile', async t => {
  const { api, env } = setup(t);
  const anonymous = await (await api('session', null)).json();
  assert.deepEqual(anonymous, {
    authenticated: false, profile: null,
    signIn: '/welcome/?next=%2Fforum%2F', signOut: '/api/access/signout'
  });
  assert.equal(await handleForum(new Request(origin + '/index.html'), env, null), null);
  assert.equal((await api('posts', null, 'GET', undefined, { 'oai-authenticated-user-id': 'ignored' })).status, 401);
  assert.equal((await api('posts/' + crypto.randomUUID() + '/photo', null)).status, 401);
  assert.equal((await api('session', 'a')).headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await (await api('session', 'a')).json()).profile, null);
  assert.equal((await api('profile', 'a', 'PUT', { name: 'One' }, { Origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await api('profile', 'a', 'PUT', { name: 'One' }, { Origin: '' })).status, 403);
  assert.equal((await api('profile', 'a', 'PUT', { tourDone: true })).status, 409);
  assert.equal((await api('posts', 'a', 'POST', upload(crypto.randomUUID()))).status, 409);
  const start = await api('profile', 'a', 'PUT', { name: '  Jam  ', area: 'Downtown', viewerId: 'b' });
  assert.deepEqual((await start.json()).profile, { name: 'Jam', area: 'Downtown', tourDone: false });
  await api('profile', 'a', 'PUT', { tourDone: true });
  await api('profile', 'a', 'PUT', { name: 'J.' });
  assert.deepEqual((await (await api('session', 'a')).json()).profile, { name: 'J.', area: 'Downtown', tourDone: true });
  assert.equal((await (await api('session', 'b')).json()).profile, null);
});

test('photo posts, threads and private saves survive across clients, with idempotent mutations', async t => {
  const { api, profile, files, env } = setup(t);
  await profile('a', 'River Walker'); await profile('b', 'Neighbor');
  const key = crypto.randomUUID();
  const created = await api('posts', 'a', 'POST', upload(key));
  assert.equal(created.status, 201);
  const { post } = await created.json();
  assert.equal(post.name, 'River Walker');
  assert.equal(post.mine, true); assert.equal(post.saved, false); assert.equal(post.replyCount, 0);
  assert.equal(post.photoUrl, '/api/forum/posts/' + post.id + '/photo');
  const other = (await (await api('posts', 'b')).json()).posts[0];
  assert.equal(other.id, post.id); assert.equal(other.mine, false);
  assert.equal((await api('posts', 'a', 'POST', upload(key))).status, 200);
  assert.equal((await api('posts', 'a', 'POST', upload(key, { caption: 'A different caption' }))).status, 409);
  assert.equal(files.size, 1);
  const path = 'posts/' + post.id;
  await api(path + '/save', 'b', 'PUT', { saved: true });
  await api(path + '/save', 'b', 'PUT', { saved: true });
  assert.deepEqual((await (await api('posts?scope=saved', 'b')).json()).posts.map(p => p.id), [post.id]);
  assert.deepEqual((await (await api('posts?scope=saved', 'a')).json()).posts, []);
  assert.deepEqual((await (await api('posts?scope=mine', 'b')).json()).posts, []);
  const reply = { body: 'I saw it after the rain.', requestId: crypto.randomUUID() };
  assert.equal((await api(path + '/replies', 'b', 'POST', reply)).status, 201);
  assert.equal((await api(path + '/replies', 'b', 'POST', reply)).status, 200);
  assert.equal((await api(path + '/replies', 'b', 'POST', { ...reply, body: 'Mistyped.' })).status, 409);
  const thread = await (await api(path, 'a')).json();
  assert.equal(thread.post.replyCount, 1); assert.equal(thread.replies[0].name, 'Neighbor');
  assert.equal(thread.replies[0].body, reply.body);
  assert.equal((await api(path + '/photo', 'b')).headers.get('Content-Type'), 'image/jpeg');
  assert.equal((await api(path + '/photo', 'b', 'HEAD')).headers.get('Content-Length'), String([...files.values()][0].length));
  assert.equal((await getOwnedSocialPost(env, 'a', post.id)).photoKey, 'forum/photos/' + post.id + '.jpg');
  assert.equal(await getOwnedSocialPost(env, 'b', post.id), null);
  assert.equal((await api(path, 'b', 'DELETE')).status, 403);
  assert.equal((await api(path, 'a', 'DELETE')).status, 200);
  assert.equal((await api(path, 'a', 'DELETE')).status, 200);
  assert.equal((await api(path, 'a')).status, 404); assert.equal((await api(path + '/photo', 'b')).status, 404);
  assert.equal((await api(path + '/save', 'b', 'PUT', { saved: true })).status, 404);
  assert.equal((await api('posts', 'a', 'POST', upload(key))).status, 410);
  assert.equal(await getOwnedSocialPost(env, 'a', post.id), null);
  assert.equal(files.size, 0);
});

test('upload validation rejects invalid image bytes and removes coordinates from JPEG metadata', async t => {
  const { api, profile, files } = setup(t);
  await profile('a', 'Neighbor');
  assert.equal((await api('posts', 'a', 'POST', upload(crypto.randomUUID(), { bytes: Buffer.from('not a JPEG') }))).status, 415);
  assert.equal((await api('posts', 'a', 'POST', upload(crypto.randomUUID(), { bytes: jpeg, type: 'image/png' }))).status, 415);
  assert.equal((await api('posts', 'a', 'POST', upload(crypto.randomUUID(), { caption: 'a'.repeat(501) }))).status, 400);
  assert.equal((await api('posts', 'a', 'POST', upload('bad-id'))).status, 400);
  assert.equal((await api('posts', 'a', 'POST', upload(crypto.randomUUID()), { 'Content-Length': '5000000' })).status, 413);
  assert.equal(files.size, 0);
  const annotation = Buffer.from('Exif\0\0GPS-PRIVATE-COORDINATES');
  const bytes = Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, annotation.length + 2]), annotation, jpeg.subarray(2)]);
  const created = await api('posts', 'a', 'POST', upload(crypto.randomUUID(), { bytes }));
  assert.equal(created.status, 201);
  const stored = Buffer.from([...files.values()][0]);
  assert.equal(stored.includes(annotation), false);
  assert.deepEqual(stored.subarray(0, 2), Buffer.from([0xff, 0xd8]));
  assert.deepEqual(stored.subarray(-2), Buffer.from([0xff, 0xd9]));
});

test('failed and overlapping photo writes are recoverable without resurrecting deleted posts', async t => {
  const { api, profile, env, files } = setup(t);
  await profile('a', 'Neighbor');
  const realPut = env.BUCKET.put;
  const key = crypto.randomUUID();
  env.BUCKET.put = () => { throw new Error('Temporary object store interruption'); };
  assert.equal((await api('posts', 'a', 'POST', upload(key))).status, 503);
  assert.deepEqual((await (await api('posts', 'a')).json()).posts, []);
  const reached = Promise.withResolvers();
  const release = Promise.withResolvers();
  env.BUCKET.put = async (...args) => {
    env.BUCKET.put = realPut;
    reached.resolve();
    await release.promise;
    realPut(...args);
  };
  const firstRetry = api('posts', 'a', 'POST', upload(key));
  await reached.promise;
  const secondRetry = await api('posts', 'a', 'POST', upload(key));
  assert.equal(secondRetry.status, 201);
  const { post } = await secondRetry.json();
  await api('posts/' + post.id, 'a', 'DELETE');
  release.resolve();
  assert.equal((await firstRetry).status, 404);
  assert.equal(files.size, 0);
  assert.deepEqual((await (await api('posts', 'a')).json()).posts, []);
});

test('keyset pagination preserves posts with the same timestamp and applies board filters', async t => {
  const { api, profile, sql } = setup(t);
  await profile('a', 'River Walker'); await profile('b', 'Neighbor');
  const insert = sql.prepare(
    "INSERT INTO forum_posts (id,owner_id,request_id,caption,category,area,photo_digest,state,created_at) VALUES (?,?,?,'Issue',?,'Central','hash','ready',?)"
  );
  for (let i = 0; i < 28; i++) {
    insert.run(crypto.randomUUID(), i < 26 ? 'a' : 'b', crypto.randomUUID(), i === 27 ? 'drain' : 'pothole', '2026-01-01T12:00:00.000Z');
  }
  const first = await (await api('posts?scope=mine&category=pothole', 'a')).json();
  assert.equal(first.posts.length, 24);
  const second = await (await api('posts?scope=mine&category=pothole&cursor=' + encodeURIComponent(first.nextCursor), 'a')).json();
  assert.equal(second.posts.length, 2); assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.posts, ...second.posts].map(p => p.id)).size, 26);
  assert.equal((await (await api('posts?category=drain', 'a')).json()).posts.length, 1);
  assert.equal((await api('posts?cursor=invalid', 'a')).status, 400);
  assert.equal((await api('posts?category=invalid', 'a')).status, 400);
});
