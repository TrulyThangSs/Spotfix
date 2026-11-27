const PREFIX = '/api/forum/';
const SIGN_IN = '/welcome/?next=%2Fforum%2F';
const SIGN_OUT = '/api/access/signout';
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const CATEGORIES = new Set(['pothole', 'streetlight', 'dumping', 'drain', 'other']);
const PHOTO_LIMIT = 4 * 1024 * 1024;
const PAGE_SIZE = 24;
const REPLY_PAGE_SIZE = 50;
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

function json(value, status = 200) {
  return Response.json(value, { status, headers: privateHeaders });
}

class ForumError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function invalid(message) { throw new ForumError(400, 'invalid_input', message); }
function noPost() { throw new ForumError(404, 'post_not_found', 'This post is no longer available.'); }
function duplicate() { throw new ForumError(409, 'request_conflict', 'This request was already used for a different update.'); }
function profileRequired() { throw new ForumError(409, 'profile_required', 'Choose your forum display name first.'); }

async function readLimited(request, limit) {
  const tooLarge = () => new ForumError(413, 'too_large', 'This upload is too large. Choose a smaller photo or shorten the text.');
  if (Number(request.headers.get('Content-Length')) > limit) throw tooLarge();
  if (!request.body) invalid('Include the data you want to submit.');
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function jsonBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ForumError(415, 'content_type', 'Submit this form as JSON.');
  }
  const bytes = await readLimited(request, 8192);
  let data;
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { invalid('The form could not be read.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) invalid('The form could not be read.');
  return data;
}

function field(value, label, max, optional = false) {
  if (optional && value == null) return '';
  if (typeof value !== 'string') invalid('Enter a valid ' + label + '.');
  const text = value.trim();
  if ((!optional && !text) || Array.from(text).length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    invalid('Enter a ' + label + ' of ' + (optional ? 'at most ' : '1 to ') + max + ' characters.');
  }
  return text;
}

function requestId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) invalid('Include a valid request ID.');
  return value.toLowerCase();
}

function categoryValue(value) {
  if (!CATEGORIES.has(value)) invalid('Choose one of the available issue categories.');
  return value;
}

function cursorValue(value) {
  if (value === null) return null;
  const parts = value.split('~');
  if (parts.length !== 2 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(parts[0]) || !UUID.test(parts[1])) {
    invalid('That page of updates is unavailable. Refresh the board.');
  }
  return parts;
}

function cursorFor(row) { return row.createdAt + '~' + row.id; }
function photoKey(id) { return 'forum/photos/' + id + '.jpg'; }

// Preserve compressed image data, while removing application metadata and comments,
// including the EXIF block that can contain a camera's GPS coordinates.
function cleanJpeg(bytes) {
  const badPhoto = () => { throw new ForumError(415, 'invalid_photo', 'Choose a valid JPEG photo.'); };
  if (bytes.length < 32 || bytes[0] !== 0xff || bytes[1] !== 0xd8) badPhoto();
  const chunks = [];
  let start = 0;
  let offset = 2;
  let sawFrame = false;
  let sawScan = false;
  let finished = false;
  let segments = 0;
  while (offset < bytes.length) {
    if (++segments > 4096) badPhoto();
    const markerStart = offset;
    if (bytes[offset] !== 0xff) badPhoto();
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) {
      finished = offset === bytes.length;
      break;
    }
    if (!marker || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || offset + 2 > bytes.length) badPhoto();
    const size = bytes[offset] * 256 + bytes[offset + 1];
    const end = offset + size;
    if (size < 2 || end > bytes.length) badPhoto();
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (size < 11) badPhoto();
      const height = bytes[offset + 3] * 256 + bytes[offset + 4];
      const width = bytes[offset + 5] * 256 + bytes[offset + 6];
      if (!height || !width || width > 8192 || height > 8192 || width * height > 32000000) badPhoto();
      sawFrame = true;
    }
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      chunks.push(bytes.subarray(start, markerStart));
      start = end;
    }
    offset = end;
    if (marker !== 0xda) continue;
    if (!sawFrame || size < 8) badPhoto();
    sawScan = true;
    // Entropy data uses FF00 escaping and may contain standalone restart markers.
    while (offset < bytes.length) {
      const next = bytes.indexOf(0xff, offset);
      if (next < 0) badPhoto();
      let markerAt = next + 1;
      while (bytes[markerAt] === 0xff) markerAt++;
      const code = bytes[markerAt];
      if (code !== 0 && !(code >= 0xd0 && code <= 0xd7)) { offset = next; break; }
      offset = markerAt + 1;
    }
  }
  if (!finished || !sawFrame || !sawScan) badPhoto();
  if (!chunks.length) return bytes;
  chunks.push(bytes.subarray(start));
  const cleaned = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let writeAt = 0;
  for (const chunk of chunks) { cleaned.set(chunk, writeAt); writeAt += chunk.length; }
  return cleaned;
}

async function parseUpload(request) {
  const type = request.headers.get('Content-Type') || '';
  if (!/^multipart\/form-data\s*;/i.test(type)) throw new ForumError(415, 'content_type', 'Attach a JPEG photo to this post.');
  const body = await readLimited(request, PHOTO_LIMIT + 16 * 1024);
  let form;
  try { form = await new Response(body, { headers: { 'Content-Type': type } }).formData(); }
  catch { invalid('The photo upload could not be read.'); }
  const photo = form.get('photo');
  if (!photo || typeof photo !== 'object' || photo.type !== 'image/jpeg' || !photo.size) {
    throw new ForumError(415, 'invalid_photo', 'Attach a JPEG photo to this post.');
  }
  if (photo.size > PHOTO_LIMIT) throw new ForumError(413, 'too_large', 'Choose a JPEG photo under 4 MiB.');
  const caption = field(form.get('caption'), 'caption', 500);
  const area = field(form.get('area'), 'neighborhood', 80, true);
  const category = categoryValue(form.get('category'));
  const key = requestId(form.get('requestId'));
  const bytes = cleanJpeg(new Uint8Array(await photo.arrayBuffer()));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const digest = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  return { caption, area, category, key, bytes, digest };
}

function shapeProfile(row) {
  return row ? { name: row.name, area: row.area, tourDone: Boolean(row.tour_done) } : null;
}

function getProfile(db, viewer) {
  return db.prepare('SELECT name, area, tour_done FROM forum_profiles WHERE user_id = ?').bind(viewer).first();
}

async function updateProfile(request, db, viewer) {
  const input = await jsonBody(request);
  const name = 'name' in input ? field(input.name, 'display name', 48) : null;
  const area = 'area' in input ? field(input.area, 'neighborhood', 80, true) : null;
  if ('tourDone' in input && typeof input.tourDone !== 'boolean') invalid('Select the tour status.');
  const tour = 'tourDone' in input ? Number(input.tourDone) : null;
  if (name === null) {
    if (area === null && tour === null) invalid('Enter a profile change.');
    const row = await db.prepare(
      'UPDATE forum_profiles SET area = COALESCE(?, area), tour_done = COALESCE(?, tour_done) WHERE user_id = ? RETURNING name, area, tour_done'
    ).bind(area, tour, viewer).first();
    if (!row) profileRequired();
    return json({ profile: shapeProfile(row) });
  }
  const row = await db.prepare(
    'INSERT INTO forum_profiles (user_id, name, area, tour_done) VALUES (?1, ?2, COALESCE(?3, \'\'), COALESCE(?4, 0)) ' +
    'ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, area = COALESCE(?3, area), tour_done = COALESCE(?4, tour_done) RETURNING name, area, tour_done'
  ).bind(viewer, name, area, tour).first();
  return json({ profile: shapeProfile(row) });
}

const postSelect =
  'SELECT p.id, a.name, p.area, p.category, p.caption, p.created_at AS createdAt, p.owner_id = ?1 AS mine, ' +
  'EXISTS (SELECT 1 FROM forum_saves s WHERE s.owner_id = ?1 AND s.post_id = p.id) AS saved, ' +
  '(SELECT COUNT(*) FROM forum_replies r WHERE r.post_id = p.id) AS replyCount ' +
  'FROM forum_posts p JOIN forum_profiles a ON a.user_id = p.owner_id WHERE p.state = \'ready\'';

function shapePost(row) {
  return { ...row, saved: Boolean(row.saved), mine: Boolean(row.mine), photoUrl: PREFIX + 'posts/' + row.id + '/photo' };
}

async function getPost(db, viewer, id) {
  const row = await db.prepare(postSelect + ' AND p.id = ?2').bind(viewer, id).first();
  if (!row) noPost();
  return shapePost(row);
}

async function getFeed(url, db, viewer) {
  const scope = url.searchParams.get('scope') || 'all';
  const category = url.searchParams.get('category') || 'all';
  const cursor = cursorValue(url.searchParams.get('cursor'));
  const filters = [];
  const params = [viewer];
  if (scope === 'mine') filters.push('p.owner_id = ?1');
  else if (scope === 'saved') filters.push('EXISTS (SELECT 1 FROM forum_saves s WHERE s.owner_id = ?1 AND s.post_id = p.id)');
  else if (scope !== 'all') invalid('Choose the board, your updates, or your saved posts.');
  if (category !== 'all') { filters.push('p.category = ?'); params.push(categoryValue(category)); }
  if (cursor) { filters.push('(p.created_at, p.id) < (?, ?)'); params.push(...cursor); }
  const conditions = filters.map(condition => ' AND ' + condition).join('');
  const { results } = await db.prepare(postSelect + conditions + ' ORDER BY p.created_at DESC, p.id DESC LIMIT ?')
    .bind(...params, PAGE_SIZE + 1).all();
  const posts = results.slice(0, PAGE_SIZE).map(shapePost);
  return json({ posts, nextCursor: results.length > PAGE_SIZE ? cursorFor(posts.at(-1)) : null });
}

async function getThread(url, db, viewer, id) {
  const post = await getPost(db, viewer, id);
  const cursor = cursorValue(url.searchParams.get('replyCursor'));
  const filter = cursor ? ' AND (r.created_at, r.id) < (?, ?)' : '';
  const { results } = await db.prepare(
    'SELECT r.id, a.name, r.body, r.created_at AS createdAt FROM forum_replies r JOIN forum_profiles a ON a.user_id = r.owner_id ' +
    'WHERE r.post_id = ?' + filter + ' ORDER BY r.created_at DESC, r.id DESC LIMIT ?'
  ).bind(id, ...(cursor || []), REPLY_PAGE_SIZE + 1).all();
  const replies = results.slice(0, REPLY_PAGE_SIZE).reverse();
  return json({ post, replies, nextReplyCursor: results.length > REPLY_PAGE_SIZE ? cursorFor(replies[0]) : null });
}

export async function getOwnedSocialPost(env, viewerId, postId) {
  if (!viewerId || !UUID.test(postId)) return null;
  const row = await env.DB.prepare('SELECT caption, area FROM forum_posts WHERE id = ? AND owner_id = ? AND state = \'ready\'')
    .bind(postId, viewerId).first();
  return row ? { ...row, photoKey: photoKey(postId) } : null;
}

async function createPost(request, env, viewer) {
  const input = await parseUpload(request);
  const db = env.DB;
  // Reserve the identity in D1 before touching R2. A retry completes an interrupted
  // identical upload; an unrelated file cannot take over its object key.
  await db.prepare(
    'INSERT INTO forum_posts (id, owner_id, request_id, caption, category, area, photo_digest, state, created_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, \'pending\', ?) ON CONFLICT (owner_id, request_id) DO NOTHING'
  ).bind(crypto.randomUUID(), viewer, input.key, input.caption, input.category, input.area, input.digest, new Date().toISOString()).run();
  const row = await db.prepare(
    'SELECT id, caption, category, area, photo_digest, state FROM forum_posts WHERE owner_id = ? AND request_id = ?'
  ).bind(viewer, input.key).first();
  if (row.state === 'deleted') throw new ForumError(410, 'deleted', 'This update was deleted.');
  if (row.photo_digest !== input.digest || row.caption !== input.caption || row.category !== input.category || row.area !== input.area) duplicate();
  if (row.state === 'ready') return json({ post: await getPost(db, viewer, row.id) });

  const key = photoKey(row.id);
  await env.BUCKET.put(key, input.bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  await db.prepare('UPDATE forum_posts SET state = \'ready\' WHERE id = ? AND state = \'pending\'').bind(row.id).run();
  try {
    return json({ post: await getPost(db, viewer, row.id) }, 201);
  } catch (error) {
    // An owner may have deleted the post while another identical PUT was in flight.
    if (error instanceof ForumError && error.status === 404) await env.BUCKET.delete(key);
    throw error;
  }
}

async function addReply(request, db, viewer, id) {
  const input = await jsonBody(request);
  const body = field(input.body, 'reply', 500);
  const key = requestId(input.requestId);
  const inserted = await db.prepare(
    'INSERT INTO forum_replies (id, post_id, owner_id, request_id, body, created_at) ' +
    'SELECT ?, p.id, ?, ?, ?, ? FROM forum_posts p WHERE p.id = ? AND p.state = \'ready\' ' +
    'ON CONFLICT (owner_id, request_id) DO NOTHING'
  ).bind(crypto.randomUUID(), viewer, key, body, new Date().toISOString(), id).run();
  const row = await db.prepare(
    'SELECT r.id, r.post_id, a.name, r.body, r.created_at AS createdAt FROM forum_replies r ' +
    'JOIN forum_profiles a ON a.user_id = r.owner_id WHERE r.owner_id = ? AND r.request_id = ?'
  ).bind(viewer, key).first();
  if (!row) noPost();
  if (row.post_id !== id || row.body !== body) duplicate();
  const { post_id, ...reply } = row;
  return json({ reply }, inserted.meta.changes ? 201 : 200);
}

async function savePost(request, db, viewer, id) {
  const input = await jsonBody(request);
  if (typeof input.saved !== 'boolean') invalid('Choose whether to save the post.');
  if (input.saved) {
    await db.prepare(
      'INSERT INTO forum_saves (owner_id, post_id) SELECT ?, id FROM forum_posts WHERE id = ? AND state = \'ready\' ' +
      'ON CONFLICT (owner_id, post_id) DO NOTHING'
    ).bind(viewer, id).run();
  } else {
    await db.prepare('DELETE FROM forum_saves WHERE owner_id = ? AND post_id = ?').bind(viewer, id).run();
  }
  const post = await getPost(db, viewer, id);
  return json({ saved: post.saved, post });
}

async function deletePost(env, viewer, id) {
  const db = env.DB;
  const row = await db.prepare('SELECT owner_id FROM forum_posts WHERE id = ?').bind(id).first();
  if (!row) noPost();
  if (row.owner_id !== viewer) throw new ForumError(403, 'not_owner', 'Only the author can delete this post.');
  // Retain only the idempotency record. The board and private photo route hide
  // the update immediately, even if R2 needs another attempt to delete its bytes.
  await db.batch([
    db.prepare('UPDATE forum_posts SET state = \'deleted\', caption = \'\', area = \'\', category = \'other\', photo_digest = \'\' WHERE id = ?').bind(id),
    db.prepare('DELETE FROM forum_replies WHERE post_id = ?').bind(id),
    db.prepare('DELETE FROM forum_saves WHERE post_id = ?').bind(id)
  ]);
  await env.BUCKET.delete(photoKey(id));
  return json({ deleted: true });
}

async function servePhoto(env, id, method) {
  const row = await env.DB.prepare('SELECT id FROM forum_posts WHERE id = ? AND state = \'ready\'').bind(id).first();
  if (!row) noPost();
  const key = photoKey(id);
  const file = method === 'HEAD' ? await env.BUCKET.head(key) : await env.BUCKET.get(key);
  if (!file) throw new ForumError(404, 'photo_not_found', 'This photo is unavailable.');
  const headers = {
    ...privateHeaders, 'Content-Type': 'image/jpeg', 'Content-Length': String(file.size),
    'Content-Disposition': 'inline; filename="neighborhood-photo.jpg"'
  };
  return new Response(method === 'HEAD' ? null : file.body, { headers });
}

function methodNotAllowed() { throw new ForumError(405, 'method_not_allowed', 'Use the action shown on the board.'); }

/**
 * The enclosing worker supplies the trusted, Site-scoped viewer ID. No browser
 * field or request header is consulted here for account or ownership decisions.
 */
export async function handleForum(request, env, viewerId) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(PREFIX)) return null;
  const path = url.pathname.slice(PREFIX.length);
  const method = request.method;
  try {
    if (path === 'session' && method === 'GET') {
      const profile = viewerId ? shapeProfile(await getProfile(env.DB, viewerId)) : null;
      return json({ authenticated: Boolean(viewerId), profile, signIn: SIGN_IN, signOut: SIGN_OUT });
    }
    if (!viewerId) throw new ForumError(401, 'sign_in_required', 'Sign in to open the neighborhood forum.');
    const read = method === 'GET' || method === 'HEAD';
    if (!read && request.headers.get('Origin') !== url.origin) {
      throw new ForumError(403, 'origin_required', 'Open the forum on this site to make changes.');
    }
    if (path === 'profile') {
      if (method !== 'PUT') methodNotAllowed();
      return await updateProfile(request, env.DB, viewerId);
    }
    if (!read && !await getProfile(env.DB, viewerId)) profileRequired();
    if (path === 'posts') {
      if (method === 'GET') return await getFeed(url, env.DB, viewerId);
      if (method === 'POST') return await createPost(request, env, viewerId);
      methodNotAllowed();
    }
    const [resource, id, action, ...extra] = path.split('/');
    if (resource !== 'posts' || !UUID.test(id) || extra.length > 0) {
      throw new ForumError(404, 'not_found', 'That forum page is unavailable.');
    }
    if (action === undefined) {
      if (method === 'GET') return await getThread(url, env.DB, viewerId, id);
      if (method === 'DELETE') return await deletePost(env, viewerId, id);
      methodNotAllowed();
    }
    if (action === 'photo') {
      if (!read) methodNotAllowed();
      return await servePhoto(env, id, method);
    }
    if (action === 'save') {
      if (method !== 'PUT') methodNotAllowed();
      return await savePost(request, env.DB, viewerId, id);
    }
    if (action === 'replies') {
      if (method !== 'POST') methodNotAllowed();
      return await addReply(request, env.DB, viewerId, id);
    }
    throw new ForumError(404, 'not_found', 'That forum page is unavailable.');
  } catch (error) {
    if (error instanceof ForumError) return json({ error: error.message, code: error.code }, error.status);
    return json({ error: 'The forum could not finish this request. Please try again.', code: 'temporarily_unavailable' }, 503);
  }
}
