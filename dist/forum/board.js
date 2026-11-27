import { memberFetch } from '../member-session.js';
import { esc, issues } from '../core.js';
import { icon } from '../icons.js';
import { preparePhoto } from '../photo.js';

const topics = {
  all: 'All issues', pothole: 'Potholes', streetlight: 'Streetlights',
  dumping: 'Illegal dumping', drain: 'Storm drains', other: 'Other'
};
const samples = [
  ['streetlight', 'A closer look at a streetlight', 'The mesh around the lamp is visible where its outer cover would sit. A close photo can help a crew identify the fixture.'],
  ['pothole', 'Rain collecting in broken pavement', 'A pool of rainwater marks a jagged opening in the road. The edge of the surrounding asphalt helps show its size.'],
  ['dumping', 'Discarded furniture beside a wall', 'A sofa, boards, and loose items are piled against the wall. A wide photo shows what a collection crew would need to remove.'],
  ['drain', 'Debris caught at a storm drain', 'Sticks and containers have gathered at the drain. The water around the grate shows where runoff is collecting.']
].map(([category, title, caption]) => ({
  id: 'example-' + category, name: 'Field example', area: '', category, title, caption,
  alt: issues[category].alt, photoUrl: '/assets/photos/' + category + '.webp',
  example: true, mine: false, saved: false, replyCount: 0
}));
const sampleById = new Map(samples.map(post => [post.id, post]));

const glyphs = {
  board: '<rect x="3" y="3" width="7" height="10" rx="1.6"/><rect x="14" y="3" width="7" height="6" rx="1.6"/><rect x="14" y="12" width="7" height="9" rx="1.6"/><rect x="3" y="16" width="7" height="5" rx="1.6"/>',
  bookmark: '<path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5v16l-6-3.7-6 3.7z"/>',
  bubble: '<path d="M21 11.6a8.5 8.5 0 0 1-8.8 8.2 9.7 9.7 0 0 1-4.1-.9L3 20.3l1.3-4.4a7.8 7.8 0 0 1-1.2-4.3 8.5 8.5 0 0 1 8.8-8.2A8.5 8.5 0 0 1 21 11.6Z"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>'
};
function glyph(name) {
  if (!glyphs[name]) return icon(name);
  return '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">' + glyphs[name] + '</svg>';
}
const labelOf = category => issues[category]?.label || 'Other maintenance';
const avatar = name => (name || '').trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '•';
function byline(post) {
  if (post.example) return '<span class="nb-paper-mark" aria-hidden="true"><i></i><i></i><i></i></span><span>Field example</span>';
  return '<span class="nb-avatar" aria-hidden="true">' + esc(avatar(post.name)) + '</span><span>' + esc(post.name) + '</span>';
}
function dateLabel(date) {
  const when = new Date(date);
  if (Number.isNaN(when.valueOf())) return '';
  return new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', ...(when.getFullYear() !== new Date().getFullYear() ? {year:'numeric'} : {})}).format(when);
}
function postPhoto(post) {
  return post.example ? post.photoUrl : '/api/forum/posts/' + encodeURIComponent(post.id) + '/photo';
}
function shortCaption(post) { return post.title || post.caption; }
function topicOptions() {
  return Object.entries(topics).filter(([id]) => id !== 'all')
    .map(([id,label]) => '<option value="' + id + '">' + esc(label) + '</option>').join('');
}
function chip(post) {
  return '<span class="nb-topic-chip" data-topic="' + esc(post.category) + '"><i aria-hidden="true"></i>' + esc(labelOf(post.category)) + '</span>';
}
function shareLabel(post) {
  if (post.example) return 'Preview photo sharing';
  return post.mine ? 'Share photo' : 'Share forum link';
}
function cardMarkup(post, index) {
  const title = shortCaption(post);
  const id = esc(post.id);
  const openLabel = esc((post.example ? 'Open field example. ' : 'Open photo thread. ') + title);
  const save = post.example ? '' : '<button type="button" class="nb-save" data-act="save" aria-label="' +
    (post.saved ? 'Remove from saved posts' : 'Save post') + '" aria-pressed="' + !!post.saved + '">' + glyph('bookmark') + '</button>';
  const discussion = post.example ? 'View example' : (post.replyCount === 1 ? '1 reply' : (post.replyCount || 0) + ' replies');
  return '<li class="nb-cell" data-id="' + id + '"><article class="nb-tile nb-crop-' + (index % 4) + '" data-topic="' + esc(post.category) + '">' +
    '<div class="nb-image"><button type="button" class="nb-image-open" data-act="thread" aria-label="' + openLabel + '">' +
    '<img alt="" src="' + esc(postPhoto(post)) + '"' + (index < 4 ? '' : ' loading="lazy"') + ' decoding="async"></button>' +
    chip(post) + save + '</div><div class="nb-tile-info"><button type="button" class="nb-caption" data-act="thread">' + esc(title) + '</button>' +
    '<div class="nb-byline">' + byline(post) + (post.area ? '<span class="nb-area" title="' + esc(post.area) + '">' + esc(post.area) + '</span>' : '') + '</div>' +
    '<div class="nb-tile-actions"><button type="button" class="nb-quiet" data-act="thread"><span class="nb-comment-icon">' + glyph(post.example ? 'layers' : 'bubble') + '</span>' +
    '<span data-replies>' + esc(discussion) + '</span></button><button type="button" class="nb-share-card" data-act="share"' +
    (index === 0 ? ' data-tour="share"' : '') + ' aria-label="' + esc(shareLabel(post) + '. ' + title) + '" title="' + esc(shareLabel(post)) + '">' +
    glyph('share') + '</button></div></div></article></li>';
}
function button(text, action, style = 'light') {
  return '<button type="button" class="nb-btn nb-' + style + '" data-act="' + action + '">' + text + '</button>';
}
async function request(path, options = {}) {
  const response = await memberFetch('/api/forum/' + path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || (response.status === 401 ? 'Sign in again to open the forum.' : 'The forum could not complete that request. Please try again.'));
    error.status = response.status;
    throw error;
  }
  return data;
}
function json(method, body) {
  return {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)};
}
function queryPost(id) { return 'posts/' + encodeURIComponent(id); }
function threadURL(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set('post', id);
  else url.searchParams.delete('post');
  return url;
}
function modalHeader(title) {
  return '<header class="nb-modal-head"><h2 class="nb-modal-title" id="nb-dialog-title">' + title + '</h2>' +
    '<button type="button" class="nb-icon nb-close" data-act="close" aria-label="Close dialog">' + glyph('x') + '</button></header>';
}

export function mountBoard(root, {profile, share}) {
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  const posts = new Map();
  const saving = new Set();
  let scope = 'all', topic = 'all', cursor = null, displayed = [], loading = false;
  let feedQuery, feedError = '', currentDialog = null, currentPost = null, threadRequest, draft, draftGeneration = 0;
  let visibleReplies = [], replyCursor = null;
  let replyRequest = null, postingReply = false, postingPhoto = false, deleting = false, toastTimer, opener = null;
  root.innerHTML = '<div class="nb-board"><section class="nb-heading" aria-labelledby="nb-heading"><div class="nb-heading-copy">' +
    '<h1 id="nb-heading">Neighborhood board<span>.</span></h1><p>Street photos and conversations from around the neighborhood.</p></div>' +
    '<button type="button" class="nb-btn nb-primary nb-new" data-tour="compose" data-act="compose">' + glyph('plus') + 'New post</button></section>' +
    '<nav class="nb-scopes" aria-label="Forum views">' +
    '<button type="button" class="nb-scope" data-scope="all" data-tour="feed" aria-pressed="true">' + glyph('board') + 'All posts</button>' +
    '<button type="button" class="nb-scope" data-scope="saved" data-tour="saved" aria-pressed="false">' + glyph('bookmark') + 'Saved</button>' +
    '<button type="button" class="nb-scope" data-scope="mine" aria-pressed="false">' + glyph('person') + 'My posts</button></nav>' +
    '<div class="nb-filters" role="group" aria-label="Filter posts by issue">' +
    Object.entries(topics).map(([id,label]) => '<button type="button" data-filter="' + id + '" class="nb-filter" aria-pressed="' + (id === 'all') + '">' +
      (id === 'all' ? '' : '<i data-topic="' + id + '" aria-hidden="true"></i>') + esc(label) + '</button>').join('') +
    '</div><section class="nb-results" aria-label="Photo feed" aria-busy="true"></section>' +
    '<div class="nb-toast" role="status" aria-live="polite"></div></div>' +
    '<dialog class="nb-dialog" aria-labelledby="nb-dialog-title"></dialog>';
  const board = root.querySelector('.nb-board'), results = board.querySelector('.nb-results');
  const dialog = root.querySelector('.nb-dialog'), status = board.querySelector('.nb-toast');
  const known = id => posts.get(id) || sampleById.get(id);
  function announce(message) {
    clearTimeout(toastTimer);
    status.textContent = message;
    status.classList.toggle('nb-visible', Boolean(message));
    if (message) toastTimer = setTimeout(() => status.classList.remove('nb-visible'), 4400);
  }
  // Span grid rows by each finished card's height. Reading order stays chronological across rows.
  const masonry = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const {target} of entries) {
      const cell = target.parentElement;
      if (cell?.classList.contains('nb-cell')) cell.style.gridRowEnd = 'span ' + Math.ceil((target.getBoundingClientRect().height + 22) / 4);
    }
  }) : null;
  function mountMasonry() {
    const grid = results.querySelector('.nb-grid');
    if (!grid || !masonry) return;
    grid.classList.add('nb-measured');
    for (const tile of grid.querySelectorAll('.nb-tile')) {
      tile.parentElement.style.gridRowEnd = 'span ' + Math.ceil((tile.getBoundingClientRect().height + 22) / 4);
      masonry.observe(tile);
    }
  }
  function emptyBox(title, description, action, second = true) {
    return '<div class="nb-empty"><div class="nb-empty-art" aria-hidden="true"><i></i><i></i><i>' + glyph(scope === 'saved' ? 'bookmark' : 'photo') + '</i></div>' +
      '<h2>' + esc(title) + '</h2><p>' + esc(description) + '</p><div class="nb-empty-actions">' + action +
      (second ? '<button class="nb-link" type="button" data-act="sample-share" data-tour="share">Preview photo sharing</button>' : '') + '</div></div>';
  }
  function renderFeed() {
    masonry?.disconnect();
    results.setAttribute('aria-busy', String(loading));
    const examples = scope === 'all' && !loading && !displayed.length && !feedError ?
      samples.filter(p => topic === 'all' || p.category === topic) : [];
    const rows = displayed.length ? displayed : examples;
    let html = '';
    if (feedError) {
      html += '<div class="nb-incident" role="alert"><p>' + esc(feedError.message) + '</p>' + button('Try again','retry') + '</div>';
    }
    if (rows.length) {
      const heading = examples.length ? 'Field examples' : ({all:'Latest posts',saved:'Saved posts',mine:'My posts'})[scope];
      html += '<header class="nb-results-head"><h2>' + heading + '</h2>' +
        (examples.length ? '<p>Sample photos from the issue guide. Add one from your block.</p>' : '') + '</header>' +
        '<ul class="nb-grid" aria-label="' + heading + '">' + rows.map(cardMarkup).join('') + '</ul>';
      if (cursor) html += '<div class="nb-load">' + button(loading ? 'Loading…' : 'Load more posts','more') + '</div>';
    } else if (loading) {
      html += '<div class="nb-pending" role="status">Loading the board…</div>';
    } else if (!feedError) {
      if (scope === 'saved' && topic === 'all') {
        html += emptyBox('Your saved posts go here', 'Select the bookmark on a neighbor’s photo to keep its thread handy.', button('Explore posts','reset'));
      } else if (scope === 'mine' && topic === 'all') {
        html += emptyBox('Your first neighborhood photo', 'Add a photo and a few words about what you noticed.', button('Create a post','compose','primary'));
      } else {
        html += emptyBox('No posts for this issue yet', 'Choose another issue or start a conversation with your own photo.', button('See all issues','clear-filter'));
      }
    } else if (!rows.length) {
      html += '<button class="nb-link" type="button" data-tour="share" data-act="sample-share">Preview photo sharing</button>';
    }
    results.innerHTML = html;
    mountMasonry();
  }
  async function fetchFeed(append = false) {
    if (append && (loading || !cursor)) return;
    feedQuery?.abort();
    const run = new AbortController();
    feedQuery = run;
    feedError = '';
    if (!append) { displayed = []; cursor = null; }
    loading = true;
    renderFeed();
    const params = new URLSearchParams({scope,category:topic});
    if (append) params.set('cursor', cursor);
    try {
      const data = await request('posts?' + params, {signal:run.signal});
      if (signal.aborted || run !== feedQuery) return;
      const seen = new Set(displayed.map(p => p.id));
      for (const p of data.posts) {
        posts.set(p.id,p);
        if (!seen.has(p.id)) { displayed.push(p); seen.add(p.id); }
      }
      cursor = data.nextCursor || null;
    } catch (error) {
      if (run.signal.aborted || signal.aborted || run !== feedQuery) return;
      feedError = error;
    } finally {
      if (!signal.aborted && run === feedQuery) { loading = false; renderFeed(); }
    }
  }
  function filter(nextScope, nextTopic) {
    scope = nextScope; topic = nextTopic;
    for (const el of board.querySelectorAll('[data-scope]')) el.setAttribute('aria-pressed', String(el.dataset.scope === scope));
    for (const el of board.querySelectorAll('[data-filter]')) el.setAttribute('aria-pressed', String(el.dataset.filter === topic));
    void fetchFeed();
  }
  function syncCard(post) {
    const tile = [...results.querySelectorAll('.nb-cell')].find(node => node.dataset.id === post.id);
    if (!tile) return;
    const saveButton = tile.querySelector('[data-act="save"]');
    if (saveButton) {
      saveButton.setAttribute('aria-pressed', String(!!post.saved));
      saveButton.setAttribute('aria-label', post.saved ? 'Remove from saved posts' : 'Save post');
    }
    const count = tile.querySelector('[data-replies]');
    if (count) count.textContent = post.replyCount === 1 ? '1 reply' : (post.replyCount || 0) + ' replies';
  }
  async function savePost(post) {
    if (!post || post.example || saving.has(post.id)) return;
    saving.add(post.id);
    const selected = !post.saved;
    try {
      await request(queryPost(post.id) + '/save', {...json('PUT',{saved:selected}), signal});
      if (signal.aborted) return;
      post.saved = selected; posts.set(post.id,post);
      const index = displayed.findIndex(p => p.id === post.id);
      if (index !== -1) displayed[index] = post;
      if (!selected && scope === 'saved') {
        displayed = displayed.filter(p => p.id !== post.id);
        renderFeed();
        if (!dialog.open) board.querySelector('[data-scope="saved"]').focus({preventScroll:true});
      } else syncCard(post);
      const detailSave = dialog.querySelector('[data-act="save"]');
      if (currentPost?.id === post.id && detailSave) {
        currentPost.saved = selected;
        detailSave.setAttribute('aria-pressed', String(selected));
        detailSave.innerHTML = glyph('bookmark') + (selected ? 'Saved' : 'Save');
      }
      announce(selected ? 'Added to saved posts.' : 'Removed from saved posts.');
    } catch (error) { if (!signal.aborted) announce(error.message); }
    finally { saving.delete(post.id); }
  }
  function showDialog(kind, openerElement) {
    currentDialog = kind;
    opener = openerElement || document.activeElement;
    dialog.dataset.kind = kind;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    dialog.querySelector('.nb-close')?.focus({preventScroll:true});
  }
  function closeDialog(syncURL = true) {
    if (postingPhoto || deleting || postingReply) return;
    const wasThread = currentDialog === 'thread';
    currentDialog = null; currentPost = null; replyRequest = null;
    threadRequest?.abort(); draftGeneration++;
    draft = null;
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    if (opener?.isConnected) opener.focus({preventScroll:true});
    else if (root.isConnected) board.querySelector('.nb-new')?.focus({preventScroll:true});
    if (wasThread && syncURL && new URL(location.href).searchParams.has('post')) {
      if (history.state?.nbThread) history.back();
      else history.replaceState(history.state,'',threadURL(null));
    }
  }
  function threadPicture(post) {
    return '<figure class="nb-thread-picture" data-topic="' + esc(post.category) + '"><img src="' + esc(postPhoto(post)) +
      '" alt="' + esc(post.alt || post.caption) + '">' + chip(post) + '</figure>';
  }
  function renderReplies(list) {
    if (!list.length) return '<p class="nb-no-replies">Add the first reply to this photo.</p>';
    return '<ol class="nb-replies">' + list.map(r => '<li><span class="nb-avatar" aria-hidden="true">' + esc(avatar(r.name)) +
      '</span><div><p class="nb-reply-by"><strong>' + esc(r.name) + '</strong><time datetime="' + esc(r.createdAt) + '">' +
      esc(dateLabel(r.createdAt)) + '</time></p><p class="nb-reply-body">' + esc(r.body) + '</p></div></li>').join('') + '</ol>';
  }
  function threadContents(post, previewReplies = false) {
    const discussion = !post.example || previewReplies;
    const actions = '<div class="nb-thread-actions">' + (!discussion ? '' : '<button type="button" class="nb-pill" data-act="save" aria-pressed="' +
      !!post.saved + '">' + glyph('bookmark') + (post.saved ? 'Saved' : 'Save') + '</button>') +
      '<button type="button" class="nb-pill" data-act="share">' + glyph('share') + esc(shareLabel(post)) + '</button>' +
      (post.mine ? '<button type="button" class="nb-delete-link" data-act="delete-prompt">Delete</button>' : '') + '</div>';
    const replyArea = !discussion ?
      '<div class="nb-example-note"><h3>See the maintenance ticket</h3><p>Open this field example in the reporter to try the photo, map, and draft.</p>' +
      '<a class="nb-btn nb-light" href="/reporter/#demo/' + esc(post.category) + '">' + glyph('file') + 'Open sample report</a></div>' :
      '<section class="nb-discussion" aria-label="Replies"><h3>Replies</h3><div data-reply-list aria-live="polite">' +
      (previewReplies ? '' : 'Loading replies…') + '</div>' +
      '<form class="nb-reply-form"><label class="nb-sr-only" for="nb-reply">Your reply</label><textarea id="nb-reply" name="body" rows="2" maxlength="500" required placeholder="Add to the conversation…"></textarea>' +
      '<div class="nb-reply-foot"><p class="nb-inline-error" data-reply-status role="status"></p><button class="nb-btn nb-dark" type="submit">Reply</button></div></form></section>';
    return modalHeader(post.example ? 'Field example' : 'Photo thread') + '<div class="nb-thread-layout">' + threadPicture(post) +
      '<div class="nb-thread-text"><div class="nb-thread-by"><span class="nb-byline">' + byline(post) + '</span>' +
      (!post.example && dateLabel(post.createdAt) ? '<time datetime="' + esc(post.createdAt) + '">' + esc(dateLabel(post.createdAt)) + '</time>' : '') +
      '</div>' + (post.example ? '<h3 class="nb-example-title">' + esc(post.title) + '</h3>' : '') +
      '<p class="nb-full-caption">' + esc(post.caption) + '</p>' +
      (post.area ? '<p class="nb-place">' + glyph('pin') + esc(post.area) + '</p>' : '') +
      actions + '<div data-delete-panel></div>' + replyArea + '</div></div>';
  }
  function updateConversation() {
    const list = dialog.querySelector('[data-reply-list]');
    list.innerHTML = (replyCursor ? button('Earlier replies','earlier-replies') : '') + renderReplies(visibleReplies);
  }
  async function retrieveThread(id, cached = null, earlier = false) {
    threadRequest?.abort();
    const run = new AbortController();
    threadRequest = run;
    try {
      const params = earlier && replyCursor ? '?replyCursor=' + encodeURIComponent(replyCursor) : '';
      const {post, replies, nextReplyCursor} = await request(queryPost(id) + params, {signal:run.signal});
      if (run.signal.aborted || signal.aborted || currentDialog !== 'thread') return;
      currentPost = post;
      posts.set(post.id,post);
      const shown = displayed.findIndex(p => p.id === post.id);
      if (shown !== -1) displayed[shown] = post;
      if (!cached || !dialog.querySelector('[data-reply-list]')) {
        dialog.innerHTML = threadContents(post);
        dialog.querySelector('.nb-close')?.focus({preventScroll:true});
      }
      visibleReplies = earlier ? [...(replies || []), ...visibleReplies] : (replies || []);
      replyCursor = nextReplyCursor;
      updateConversation();
      syncCard(post);
      return true;
    } catch (error) {
      if (run.signal.aborted || signal.aborted || currentDialog !== 'thread') return;
      const list = dialog.querySelector('[data-reply-list]');
      const errorMarkup = '<div class="nb-incident" role="alert"><p>' + esc(error.message) + '</p>' +
        (error.status === 404 ? '' : button('Try again',earlier ? 'earlier-replies' : 'retry-thread')) + '</div>';
      if (list) list.innerHTML = errorMarkup + (earlier ? renderReplies(visibleReplies) : '');
      else dialog.innerHTML = modalHeader('Photo thread') + errorMarkup;
    }
  }
  function openThread(id, trigger, push = true) {
    const previous = known(id);
    if (push && new URL(location.href).searchParams.get('post') !== id) history.pushState({...history.state, nbThread:true},'',threadURL(id));
    currentPost = previous || {id};
    replyRequest = null; replyCursor = null; visibleReplies = [];
    dialog.innerHTML = previous ? threadContents(previous) : modalHeader('Photo thread') + '<p class="nb-pending" role="status">Opening this photo…</p>';
    showDialog('thread',trigger);
    if (!previous?.example) return retrieveThread(id,previous);
  }
  async function submitReply(form) {
    if (postingReply || currentDialog !== 'thread' || currentPost?.example) return;
    const body = form.elements.body.value.trim();
    if (!body) { form.elements.body.focus(); return; }
    const id = currentPost.id, note = form.querySelector('[data-reply-status]'), send = form.querySelector('button[type=submit]');
    if (!replyRequest || replyRequest.body !== body) replyRequest = {body, requestId:crypto.randomUUID()};
    postingReply = true; send.disabled = true; form.elements.body.readOnly = true; note.textContent = 'Posting reply…';
    try {
      await request(queryPost(id) + '/replies', {...json('POST',replyRequest), signal});
      if (signal.aborted || currentPost?.id !== id) return;
      replyRequest = null; form.reset(); announce('Reply added.');
      await retrieveThread(id,currentPost);
      note.textContent = '';
    } catch (error) { if (!signal.aborted) note.textContent = error.message; }
    finally { postingReply = false; send.disabled = false; form.elements.body.readOnly = false; }
  }
  function composeContents(area) {
    return modalHeader('New photo post') + '<form class="nb-compose"><div class="nb-compose-layout">' +
      '<div class="nb-photo-col"><input class="nb-sr-only" type="file" id="nb-file" name="photo" accept="image/*" tabindex="-1">' +
      '<button class="nb-upload" type="button" data-act="pick-file" aria-label="Choose a photo"><span class="nb-upload-placeholder"><i>' +
      glyph('photo') + '</i><strong>Choose a photo</strong><small>or drop one here</small></span></button>' +
      '<p class="nb-upload-note">JPEG, PNG, WebP, or another image your browser can open.</p></div>' +
      '<div class="nb-compose-fields"><label for="nb-caption">Caption</label><textarea name="caption" id="nb-caption" maxlength="500" required rows="4" placeholder="What did you notice on your block?"></textarea>' +
      '<output class="nb-count" id="nb-count">0 / 500</output><label for="nb-topic">Issue type</label><div class="nb-select"><select name="category" id="nb-topic">' +
      topicOptions() + '</select>' + glyph('chevron') + '</div><label for="nb-area">Neighborhood <small>Optional</small></label>' +
      '<input type="text" id="nb-area" name="area" maxlength="80" placeholder="Neighborhood or nearby landmark" value="' + esc(area) + '">' +
      '</div></div><footer class="nb-compose-foot"><div class="nb-publish-note"><p>Visible to forum members.</p>' +
      '<p class="nb-inline-error" role="status" data-compose-status></p></div><button type="submit" class="nb-btn nb-primary" data-publish>Post photo</button></footer></form>';
  }
  function showSelectedPhoto(control, source) {
    control.innerHTML = '<img alt="Selected photo preview"><span class="nb-change-image">' + glyph('photo') + 'Change photo</span>';
    control.querySelector('img').src = source;
    control.setAttribute('aria-label','Change selected photo');
  }
  function openCompose(trigger) {
    draft = {photo:null, requestId:crypto.randomUUID()}; draftGeneration++;
    dialog.innerHTML = composeContents(profile.area || '');
    dialog.querySelector('#nb-topic').value = 'other';
    showDialog('compose',trigger);
    const drop = dialog.querySelector('.nb-upload');
    drop.addEventListener('dragover', e => {e.preventDefault(); if (!postingPhoto) drop.classList.add('nb-dragging');});
    drop.addEventListener('dragleave', () => drop.classList.remove('nb-dragging'));
    drop.addEventListener('drop', e => {e.preventDefault(); drop.classList.remove('nb-dragging'); if (!postingPhoto) void chooseFile(e.dataTransfer.files[0]);});
  }
  async function chooseFile(file) {
    if (!file || !draft || postingPhoto) return;
    const generation = ++draftGeneration, editing = draft;
    const note = dialog.querySelector('[data-compose-status]'), control = dialog.querySelector('.nb-upload'), publish = dialog.querySelector('[data-publish]');
    publish.disabled = true; note.textContent = 'Preparing photo…'; editing.preparing = true;
    try {
      const {blob,data} = await preparePhoto(file);
      if (draft !== editing || generation !== draftGeneration || signal.aborted) return;
      if (blob.size > 4 * 1024 * 1024) throw new Error('The prepared photo is too large. Choose a smaller image.');
      editing.photo = blob;
      showSelectedPhoto(control,data);
      note.textContent = '';
    } catch (error) { if (draft === editing && generation === draftGeneration) note.textContent = error.message; }
    finally {
      if (draft === editing && generation === draftGeneration) { publish.disabled = false; editing.preparing = false; }
    }
  }
  async function publishPhoto(form) {
    if (!draft || draft.preparing || postingPhoto) return;
    const note = form.querySelector('[data-compose-status]'), submit = form.querySelector('[data-publish]');
    if (!draft.photo) {
      note.textContent = 'Choose a photo to publish.'; form.querySelector('.nb-upload').focus(); return;
    }
    const caption = form.elements.caption.value.trim();
    if (!caption) { note.textContent = 'Add a caption for this photo.'; form.elements.caption.focus(); return; }
    // Reuse an id across network retries. Substantive edits form a new submission.
    const fields = [caption, form.elements.category.value, form.elements.area.value.trim()];
    const last = draft.lastSubmission;
    if (last && (last.photo !== draft.photo || fields.some((value, i) => value !== last.fields[i]))) draft.requestId = crypto.randomUUID();
    draft.lastSubmission = {photo:draft.photo,fields};
    const payload = new FormData();
    payload.set('photo',draft.photo,'neighborhood-photo.jpg'); payload.set('caption',caption);
    payload.set('category',form.elements.category.value); payload.set('area',form.elements.area.value.trim()); payload.set('requestId',draft.requestId);
    postingPhoto = true; submit.disabled = true; note.textContent = 'Posting photo…';
    try {
      const {post} = await request('posts',{method:'POST',body:payload,signal});
      if (signal.aborted) return;
      posts.set(post.id,post); postingPhoto = false;
      closeDialog(); filter('all','all'); announce('Photo posted to the neighborhood board.');
      openThread(post.id,board.querySelector('.nb-new'));
    } catch (error) { if (!signal.aborted) note.textContent = error.message; }
    finally { postingPhoto = false; submit.disabled = false; }
  }
  async function deleteCurrent() {
    if (!currentPost?.mine || deleting) return;
    const id = currentPost.id, panel = dialog.querySelector('[data-delete-panel]');
    const prompt = panel.querySelector('p');
    deleting = true; panel.querySelectorAll('button').forEach(b => {b.disabled = true;});
    try {
      await request(queryPost(id),{method:'DELETE',signal});
      if (signal.aborted) return;
      posts.delete(id); deleting = false; closeDialog(); void fetchFeed(); announce('Post deleted.');
    } catch (error) {
      if (!signal.aborted) { prompt.textContent = error.message; panel.querySelectorAll('button').forEach(b => {b.disabled = false;}); }
    } finally { deleting = false; }
  }

  board.addEventListener('click', e => {
    const control = e.target.closest('button');
    if (!control || !board.contains(control)) return;
    if (control.dataset.scope) { if (scope !== control.dataset.scope) filter(control.dataset.scope,'all'); return; }
    if (control.dataset.filter) { if (topic !== control.dataset.filter) filter(scope,control.dataset.filter); return; }
    const post = known(control.closest('[data-id]')?.dataset.id);
    switch (control.dataset.act) {
      case 'compose': openCompose(control); break;
      case 'thread': if (post) openThread(post.id,control); break;
      case 'save': void savePost(post); break;
      case 'share': if (post) share(post,control); break;
      case 'sample-share': share(samples[0],control); break;
      case 'more': void fetchFeed(true); break;
      case 'retry': void fetchFeed(!!displayed.length && !!cursor); break;
      case 'reset': filter('all','all'); break;
      case 'clear-filter': filter(scope,'all'); break;
    }
  },{signal});
  dialog.addEventListener('click', e => {
    if (e.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) closeDialog();
      return;
    }
    const control = e.target.closest('button[data-act]');
    if (!control) return;
    switch (control.dataset.act) {
      case 'close': closeDialog(); break;
      case 'pick-file': if (!postingPhoto) dialog.querySelector('#nb-file').click(); break;
      case 'save': void savePost(currentPost); break;
      case 'share': if (currentPost) share(currentPost,control); break;
      case 'retry-thread': void retrieveThread(currentPost.id,currentPost); break;
      case 'earlier-replies': if (replyCursor) void retrieveThread(currentPost.id,currentPost,true); break;
      case 'delete-prompt': {
        const el = dialog.querySelector('[data-delete-panel]');
        el.innerHTML = '<div class="nb-confirm"><p>Delete this photo and its conversation?</p>' +
          button('Keep post','keep') + button('Delete post','confirm-delete','danger') + '</div>';
        el.querySelector('[data-act=keep]').focus(); break;
      }
      case 'keep': dialog.querySelector('[data-delete-panel]').replaceChildren(); dialog.querySelector('[data-act=delete-prompt]').focus(); break;
      case 'confirm-delete': void deleteCurrent(); break;
    }
  },{signal});
  dialog.addEventListener('change', e => { if (e.target.id === 'nb-file') void chooseFile(e.target.files[0]); },{signal});
  dialog.addEventListener('input', e => {
    if (e.target.id === 'nb-caption') dialog.querySelector('#nb-count').textContent = e.target.value.length + ' / 500';
  },{signal});
  dialog.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.matches('.nb-compose')) void publishPhoto(e.target);
    if (e.target.matches('.nb-reply-form')) void submitReply(e.target);
  },{signal});
  dialog.addEventListener('cancel', e => {e.preventDefault(); closeDialog();},{signal});
  window.addEventListener('popstate',() => {
    const id = new URL(location.href).searchParams.get('post');
    if (id && id !== currentPost?.id) openThread(id,null,false);
    else if (!id && currentDialog === 'thread') closeDialog(false);
  },{signal});
  function openLinkedThread() {
    const params = new URL(location.href).searchParams;
    const initial = params.get('post');
    if (!initial || signal.aborted || currentDialog) return;
    const opened = openThread(initial,null,false);
    if (opened && ['x','facebook','instagram','youtube'].includes(params.get('social')) &&
        ['connected','cancelled','error'].includes(params.get('connection'))) {
      opened.then(loaded => {
        if (loaded && !signal.aborted && currentPost?.id === initial) share(currentPost,dialog.querySelector('[data-act=share]'));
      });
    }
  }
  // A tour panel shares the live form layout, without mounting its event handlers or a draft.
  function renderTourStep(key, stage) {
    stage.replaceChildren();
    if (key === 'feed' || key === 'saved') return board.querySelector('[data-tour="' + key + '"]');
    const anchor = {photo:'.nb-upload', caption:'[name="caption"]', replies:'.nb-reply-form', share:'[data-act="share"]'}[key];
    if (!anchor) return null;
    const example = sampleById.get('example-pothole');
    const panel = document.createElement('section');
    panel.className = 'nb-dialog ft-preview';
    if (key === 'photo' || key === 'caption') {
      panel.innerHTML = composeContents('');
      panel.querySelector('[name="category"]').value = key === 'photo' ? 'other' : example.category;
      if (key === 'caption') {
        showSelectedPhoto(panel.querySelector('.nb-upload'), postPhoto(example));
        panel.querySelector('[name="caption"]').value = example.caption;
        panel.querySelector('.nb-count').textContent = example.caption.length + ' / 500';
      }
    } else {
      panel.innerHTML = threadContents(example, true);
    }
    for (const node of panel.querySelectorAll('[id]')) node.id = 'tour-' + node.id;
    for (const label of panel.querySelectorAll('label[for]')) label.htmlFor = 'tour-' + label.htmlFor;
    stage.append(panel);
    return panel.querySelector(anchor);
  }
  const ready = fetchFeed();
  function refreshAuthor() {
    for (const post of posts.values()) if (post.mine) post.name = profile.name;
    renderFeed();
  }
  return {ready, openLinkedThread, renderTourStep, refreshAuthor, destroy() {
    lifetime.abort(); feedQuery?.abort(); threadRequest?.abort(); clearTimeout(toastTimer);
    masonry?.disconnect(); draftGeneration++; draft = null;
    if (dialog.open) dialog.close();
    root.replaceChildren();
  }};
}
