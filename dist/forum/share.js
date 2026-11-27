import { memberFetch } from '../member-session.js';
import { icon } from '../icons.js';
import { esc } from '../core.js';
import { asJPEG, createPhotoClip } from './clip.js';

const providers = {
  facebook: {label: 'Facebook', target: 'Page', url: 'https://www.facebook.com/', open: 'Open Facebook', note: 'Open Facebook, choose Photo/video, and attach the downloaded photo to your post.'},
  instagram: {label: 'Instagram', target: 'Account', url: 'https://www.instagram.com/', open: 'Open Instagram', note: 'Open Instagram, choose Create, then Post. Select the downloaded photo and paste your caption.'},
  x: {label: 'X', url: 'https://x.com/intent/tweet', open: 'Open X composer', note: 'Your caption opens in the X composer. Attach the downloaded photo using the media button.'},
  youtube: {label: 'YouTube', url: 'https://www.youtube.com/', open: 'Open YouTube', note: 'Download the photo and copy your caption. On YouTube, select Create, then Create post. Choose Image, attach the JPEG, and review it on your channel.'}
};
const communityFormat = 'community-photo';
const videoOption = {label:'YouTube',url:'https://www.youtube.com/upload',open:'Open YouTube Studio',note:'Make a five-second video from your photo. Download the clip and select it in YouTube Studio, or upload it privately through a connected channel.'};
const marks = {
  facebook: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14.6 21v-8h2.75l.44-3.2H14.6V7.77c0-.92.28-1.55 1.6-1.55H18V3.35c-.31-.05-1.37-.15-2.62-.15-2.63 0-4.43 1.6-4.43 4.52V9.8H8v3.2h2.95v8h3.65Z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85"><rect x="3.5" y="3.5" width="17" height="17" rx="5.3"/><circle cx="12" cy="12" r="3.8"/><circle fill="currentColor" stroke="none" cx="17.3" cy="6.8" r="1.1"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4.3 4.3h4.1l11.3 15.4h-4.2zM19.1 4.3l-5.7 6.8m-2.8 2.8-6 5.8"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="4.2" fill="currentColor"/><path d="m10 8.6 5.6 3.4-5.6 3.4z" fill="white"/></svg>'
};
let active = null;
const recentAttempts = new Map();

function button(action, label, glyph, primary = false) {
  return '<button type="button" class="sh-btn' + (primary ? ' sh-primary' : '') + '" data-do="' + action + '">' + (glyph ? icon(glyph) : '') + '<span>' + esc(label) + '</span></button>';
}
function sameSitePhoto(post) {
  const u = new URL(post.photoUrl, location.origin);
  if (u.origin !== location.origin || !['https:', 'http:'].includes(u.protocol)) throw Error('This photo is unavailable.');
  return u.href;
}
function externalReceipt(url, provider) {
  try {
    const u = new URL(url);
    const names = {facebook:['facebook.com','fb.com'],instagram:['instagram.com'],x:['x.com','twitter.com'],youtube:['youtube.com','youtu.be']}[provider];
    if (u.protocol === 'https:' && names.some(n => u.hostname === n || u.hostname.endsWith('.' + n))) return u.href;
  } catch {}
  return '';
}
function remember(key, value) {
  if (value) recentAttempts.set(key,value); else recentAttempts.delete(key);
  try {
    if (value) sessionStorage.setItem(key,JSON.stringify(value)); else sessionStorage.removeItem(key);
  } catch {}
}
function recall(key) {
  if (recentAttempts.has(key)) return recentAttempts.get(key);
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}
function download(file, objectURL) {
  const link = document.createElement('a');
  link.href = objectURL;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
}
function clipboardFallback(field) {
  field.focus();
  field.select();
  try { return document.execCommand('copy'); } catch { return false; }
}
async function copyField(field) {
  try { await navigator.clipboard.writeText(field.value); return true; }
  catch { return clipboardFallback(field); }
}
function readReturn(post) {
  const url = new URL(location.href);
  const channel = url.searchParams.get('social');
  if (url.searchParams.get('post') !== post.id || !Object.hasOwn(providers,channel)) return {};
  const state = url.searchParams.get('connection');
  const format = channel === 'youtube' && url.searchParams.get('format') === communityFormat ? communityFormat : 'video';
  for (const k of ['social','connection','message','format']) url.searchParams.delete(k);
  history.replaceState(history.state,'',url.pathname + url.search + url.hash);
  const label = providers[channel].label;
  if (state === 'connected') return {channel,format,checkConnection:true};
  if (state === 'cancelled') return {channel,format,message:label + ' connection cancelled.'};
  if (state === 'error') return {channel,format,message:label + ' could not connect. You can try connecting again.'};
  return {channel,format};
}

export function openShare(post, opener = document.activeElement) {
  if (active?.open) active.close();
  const d = document.createElement('dialog');
  d.className = 'sh-dialog';
  d.setAttribute('aria-labelledby','sh-title');
  const example = post.example === true;
  const owned = post.mine === true && !example;
  const linkOnly = !owned && !example;
  const returned = readReturn(post);
  let channel = returned.channel || 'facebook';
  let ytFormat = returned.channel === 'youtube' ? returned.format : communityFormat;
  let status = null;
  let unavailable = false;
  let file, photoURL, clip, clipURL;
  let issue = '';
  let clipIssue = '';
  let exporting = false;
  let requestBusy = false;
  let closed = false;
  const selectedTargets = {};
  const edits = {};
  const lifetime = new AbortController();
  const urls = [];
  const src = linkOnly ? '' : sameSitePhoto(post);
  const objectURL = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
  const fileName = 'spotfix-' + String(post.category || 'photo').replace(/[^a-z0-9-]/gi,'');
  const Q = selector => d.querySelector(selector);
  const threadUrl = new URL('/forum/',location.origin);
  threadUrl.searchParams.set('post',post.id);
  const heading = linkOnly ? 'Share this thread' : (example ? 'Preview sharing' : 'Share your photo');
  const options = Object.entries(providers).map(([id,p]) => '<label class="sh-option" data-network="' + id + '"><input type="radio" name="share-destination" value="' + id + '"' + (id === channel ? ' checked' : '') + '><span class="sh-option-inner"><span class="sh-mark">' + marks[id] + '</span>' + p.label + '</span></label>').join('');
  d.innerHTML = '<div class="sh-inner"><header class="sh-head"><h2 id="sh-title">' + heading + '</h2><button type="button" class="sh-close" data-do="close" aria-label="Close sharing">' + icon('x') + '</button></header>' + (linkOnly ?
    '<p class="sh-note">Send this link to someone who has access to the neighborhood forum.</p><label class="sh-label" for="sh-link">Forum thread</label><input class="sh-url" id="sh-link" readonly value="' + esc(threadUrl.href) + '"><div class="sh-actions">' + button('copy-link','Copy thread link','copy',true) + '</div>' :
    '<div class="sh-photo-line"><img src="' + esc(src) + '" alt="" width="92" height="88"><div><label class="sh-label" for="sh-caption">Caption</label><textarea id="sh-caption" rows="2" maxlength="500" spellcheck="true"></textarea></div></div><fieldset class="sh-options"><legend>Destination</legend><div>' + options + '</div></fieldset><div id="sh-actions"></div>') +
    '<p class="sh-status" role="status" aria-live="polite"></p></div>';
  document.body.append(d);
  active = d;
  const caption = Q('#sh-caption');
  if (caption) {
    caption.value = post.caption || '';
    caption.readOnly = example;
  }
  d.showModal();
  Q('.sh-close').focus({preventScroll:true});
  function announce(text) {
    if (closed) return;
    Q('.sh-status').textContent = text || '';
  }
  function rerender(action) {
    if (closed || linkOnly) return;
    render();
    if (action) Q('[data-do="' + action + '"]:not(:disabled)')?.focus({preventScroll:true});
  }
  function connection() { return status?.[channel] || {}; }
  function targetId() {
    const options = connection().targets || [];
    if (options.length === 1) return options[0].id;
    return selectedTargets[channel] || '';
  }
  function isVideo() { return channel === 'youtube' && ytFormat === 'video'; }
  function isCommunityPhoto() { return channel === 'youtube' && ytFormat === communityFormat; }
  function currentProvider() { return isVideo() ? videoOption : providers[channel]; }
  function draftKey() { return isCommunityPhoto() ? 'youtube-community' : channel; }
  function attemptKey() {
    const key = ['311-share-v1',post.id,channel,targetId() || connection().accountId || connection().label || ''];
    if (isCommunityPhoto()) key.push(communityFormat);
    return key.join('/');
  }
  function mediaFile() { return isVideo() ? clip : file; }
  function canNative(media) {
    try { return Boolean(media && navigator.share && navigator.canShare?.({files:[media]})); }
    catch { return false; }
  }
  function captionOK() {
    const size = Array.from(caption.value.trim()).length;
    return size > 0 && size <= (channel === 'x' ? 280 : 500);
  }
  function composerURL() {
    const url = new URL(currentProvider().url);
    if (channel === 'x') url.searchParams.set('text',caption.value.trim());
    return url.href;
  }
  function syncInputs() {
    if (closed || linkOnly) return;
    const manual = Q('.sh-composer');
    if (manual) manual.href = composerURL();
    const direct = Q('[data-do="publish"]');
    if (direct) {
      const targets = connection().targets || [];
      direct.disabled = requestBusy || !captionOK() || (targets.length > 1 && !targetId()) || (isVideo() && !clip);
    }
    const count = Q('.sh-count');
    if (count) {
      const n = Array.from(caption.value.trim()).length;
      count.textContent = n + ' / 280 characters';
      count.classList.toggle('sh-over',n > 280);
    }
  }
  function connectedPanel(p) {
    if (!owned) return '';
    if (!status) return '<p class="sh-account-note">' + (unavailable ? 'Account connection status is unavailable. You can still open the platform yourself.' : 'Checking your connected account…') + '</p>';
    const conn = connection();
    const settings = '/forum/connections/?social=' + channel + '&post=' + encodeURIComponent(post.id);
    const setup = '<a class="sh-btn" href="' + esc(settings) + '">Publishing connections</a>';
    if (isCommunityPhoto() && !conn.communityPostsEnabled) {
      return '<section class="sh-direct"><div><h3>YouTube photo posting</h3><p>Direct Community photo posts are available to approved YouTube API pilot projects. You can finish this photo post on YouTube.</p></div>' + setup + '</section>';
    }
    if (!conn.configured) return '<section class="sh-direct"><div><h3>Post from Spotfix</h3><p>Set up a publishing connection to use ' + p.label + ' directly.</p></div>' + setup + '</section>';
    const needsPhotoPermission = isCommunityPhoto() && conn.connected && !conn.communityPostsAuthorized;
    if (!conn.connected || needsPhotoPermission) {
      const connect = '/api/social/connect/' + channel + '?post=' + encodeURIComponent(post.id) + (isCommunityPhoto() ? '&format=' + communityFormat : '');
      const account = channel === 'facebook' ? 'a Facebook Page' : channel === 'instagram' ? 'an Instagram professional account' : 'your ' + p.label + ' account';
      const note = needsPhotoPermission ? 'Your channel is connected for videos. Authorize Community photo posts to publish a photo from here.' : 'Connect ' + account + ' to send your ' + (isVideo() ? 'private clip' : 'photo') + ' directly.';
      return '<section class="sh-direct"><div><h3>Post from Spotfix</h3><p>' + note + '</p></div><a class="sh-btn" href="' + esc(connect) + '" target="_top">' + (needsPhotoPermission ? 'Authorize photo posts' : 'Connect ' + p.label) + '</a></section>';
    }
    const targets = conn.targets || [];
    const chosen = targetId();
    let picker = '';
    if (targets.length > 1) {
      picker = '<label class="sh-label" for="sh-target">' + esc(p.target || 'Destination account') + '</label><select id="sh-target"><option value="">Choose a destination</option>' + targets.map(t => '<option value="' + esc(t.id) + '"' + (chosen === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>').join('') + '</select>';
    }
    const saved = recall(attemptKey());
    if (saved?.caption != null && !requestBusy) caption.value = saved.caption;
    const targetLabel = targets.find(t => t.id === chosen)?.name || conn.label || p.label;
    let action;
    if (saved?.published) {
      const href = externalReceipt(saved.url,channel);
      const receipt = isVideo() ? 'Uploaded privately to YouTube.' : isCommunityPhoto() ? 'YouTube accepted your public photo post.' : p.label + ' confirmed this post.';
      action = '<p class="sh-receipt">' + icon('check') + receipt + (href ? ' <a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">View on ' + p.label + '</a>' : '') + '</p>';
    } else {
      const pending = saved?.pending;
      const label = pending ? 'Resume approved upload' : isVideo() ? 'Upload privately to YouTube' : isCommunityPhoto() ? 'Publish public photo on YouTube' : 'Publish on ' + p.label;
      const review = isVideo() ? 'Your channel receives a private video. You can choose its audience in Studio.' : isCommunityPhoto() ? 'Anyone on YouTube can see the photo and caption as soon as you publish.' : 'Publishing sends this photo and caption to the selected account.';
      action = '<p>' + (pending ? 'An upload was started. Check its status or review your account before sending another copy.' : review) + '</p>' + button('publish',requestBusy ? 'Contacting ' + p.label + '…' : label,'upload',true);
    }
    return '<section class="sh-direct"><div class="sh-direct-title"><div><h3>Connected destination</h3><p>' + esc(targetLabel) + '</p></div><button class="sh-link-btn" type="button" data-do="disconnect">Disconnect</button></div>' + picker + action + '</section>';
  }
  function render() {
    const p = currentProvider();
    const yt = channel === 'youtube';
    const media = mediaFile();
    const resource = isVideo() ? 'video' : 'photo';
    const mediaBytes = media ? Math.max(1,Math.round(media.size / 1024)) + ' KB' : '';
    const count = channel === 'x' ? '<span class="sh-count"></span>' : '';
    const exampleText = p.note + ' You can practice here and share from one of your own posts.';
    let strip = '';
    if (isVideo() && clip) strip = '<div class="sh-preview"><video controls playsinline preload="metadata" src="' + esc(clipURL) + '" aria-label="Preview your five-second vertical clip"></video><div><strong>Vertical video</strong><span>5 seconds · 720 × 1280</span><span>' + esc(clip.type.split('/')[1].toUpperCase()) + ' · ' + mediaBytes + '</span></div></div>';
    let actions = '';
    if (isVideo() && !clip) actions += button('clip',exporting ? 'Making your clip…' : 'Create video preview','play-circle',true);
    if (!example && (!isVideo() || media)) actions += button('download','Download ' + resource,'download',!canNative(media));
    if (!example && canNative(media)) actions += button('native','Choose an app','share',true);
    if (!example && isVideo() && clipIssue && file) actions += button('jpeg','Download JPEG','photo');
    if (!example) {
      actions += '<a class="sh-btn sh-composer" href="' + esc(composerURL()) + '" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">' + esc(p.open) + '</a>';
      actions += '<button class="sh-link-btn" data-do="copy" type="button">' + icon('copy') + 'Copy caption</button>';
    }
    const direct = connectedPanel(p);
    const focused = Q('#sh-actions').contains(document.activeElement) ? document.activeElement : null;
    const selectFormat = yt ? '<fieldset class="sh-formats"><legend>YouTube format</legend><div>' +
      [[communityFormat,'Community photo'],['video','Private video']].map(([value,label]) => '<label><input type="radio" name="youtube-format" value="' + value + '"' + (ytFormat === value ? ' checked' : '') + (requestBusy ? ' disabled' : '') + '>' + label + '</label>').join('') + '</div></fieldset>' : '';
    const message = (isVideo() && clipIssue) || issue;
    Q('#sh-actions').innerHTML = selectFormat + '<div class="sh-instructions"><div class="sh-heading-line"><h3>' + (example ? 'Sharing preview' : isVideo() ? 'Prepare a video' : isCommunityPhoto() ? 'Post a photo on your channel' : 'Share a photo') + '</h3>' + count + '</div><p>' + esc(example ? exampleText : p.note) + '</p></div>' + strip + '<div class="sh-actions">' + actions + '</div>' + (message ? '<p class="sh-media-error">' + esc(message) + '</p>' : '') + direct;
    const previous = connection().connected && recall(attemptKey());
    caption.readOnly = example || !!previous || requestBusy;
    Q('[data-do="clip"]')?.toggleAttribute('disabled', !file || exporting || requestBusy);
    Q('[data-do="download"]')?.toggleAttribute('disabled', !media);
    Q('[data-do="disconnect"]')?.toggleAttribute('disabled',requestBusy);
    Q('#sh-target')?.toggleAttribute('disabled',requestBusy);
    d.querySelectorAll('[name="share-destination"]').forEach(radio => { radio.disabled = requestBusy; });
    syncInputs();
    if (focused?.dataset.do) Q('[data-do="' + focused.dataset.do + '"]:not(:disabled)')?.focus({preventScroll:true});
    if (focused?.name === 'youtube-format') Q('[name="youtube-format"]:checked')?.focus({preventScroll:true});
  }
  async function loadConnections() {
    try {
      const response = await memberFetch('/api/social/status', {credentials:'same-origin', cache:'no-store', signal:lifetime.signal});
      if (!response.ok) throw Error('Could not read connected accounts.');
      status = (await response.json()).providers;
      if (!status) throw Error('No account details were available.');
      if (returned.checkConnection && status[returned.channel]?.connected) {
        announce(providers[returned.channel].label + ' is connected. Review your destination before publishing.');
      }
    } catch (error) { if (error.name === 'AbortError') return; unavailable = true; }
    rerender();
  }
  async function loadPhoto() {
    try {
      const r = await memberFetch(src,{signal:lifetime.signal});
      if (!r.ok) throw Error('The photo could not be downloaded. Close this panel and reopen the post to retry.');
      const blob = await asJPEG(await r.blob());
      if (closed) return;
      file = new File([blob],fileName + '.jpg',{type:'image/jpeg'});
      photoURL = objectURL(file);
    } catch (error) { if (error.name === 'AbortError') return; issue = error.message; }
    rerender();
  }
  async function makeClip() {
    if (exporting || !file || clip) return;
    exporting = true;
    clipIssue = '';
    render();
    try {
      const blob = await createPhotoClip(file,lifetime.signal);
      if (closed) return;
      if (!blob.size || blob.size > 10 * 1024 * 1024) throw Error('This clip exceeds the 10 MB upload limit. Please try a smaller photo.');
      const extension = blob.type.includes('mp4') ? 'mp4' : 'webm';
      clip = new File([blob],fileName + '.' + extension,{type:blob.type});
      clipURL = objectURL(clip);
      if (isVideo()) announce('Your five-second clip is ready to preview.');
    } catch (error) { if (error.name !== 'AbortError') clipIssue = error.message; }
    finally { exporting = false; rerender(); if (!closed && isVideo()) Q('.sh-preview video')?.focus({preventScroll:true}); }
  }
  async function publish() {
    const conn = connection(), p = providers[channel];
    if (requestBusy || !owned || !conn.connected || !conn.configured || !captionOK()) return;
    if ((conn.targets?.length > 1 && !targetId()) || (isVideo() && !clip)) return;
    if (isCommunityPhoto() && (!conn.communityPostsEnabled || !conn.communityPostsAuthorized || !conn.accountId)) return;
    const key = attemptKey();
    const prior = recall(key);
    if (prior?.published) return;
    const attempt = prior || {id:crypto.randomUUID(),caption:caption.value.trim()};
    attempt.pending = true;
    remember(key,attempt);
    const payload = new FormData();
    payload.set('postId',post.id);
    payload.set('requestId',attempt.id);
    payload.set('caption',attempt.caption);
    if (targetId()) payload.set('targetId',targetId());
    if (channel === 'youtube') payload.set('format',ytFormat);
    if (isVideo()) payload.set('video',clip,clip.name);
    if (isCommunityPhoto()) {
      payload.set('visibility','public');
      payload.set('targetId',conn.accountId);
    }
    requestBusy = true;
    rerender();
    announce('Sending to ' + p.label + '…');
    const waiting = new AbortController();
    const timeout = setTimeout(() => waiting.abort(),80_000);
    try {
      // Keep the receipt if the resident closes the sheet after approving the upload.
      const response = await memberFetch('/api/social/publish/' + channel,{method:'POST',body:payload,credentials:'same-origin',signal:waiting.signal});
      const data = await response.json();
      if (response.ok && data.published === true) {
        remember(key,{...attempt,pending:false,published:true,url:externalReceipt(data.url,channel)});
        announce(isVideo() ? 'YouTube accepted the private upload.' : isCommunityPhoto() ? 'YouTube accepted your public photo post.' : p.label + ' confirmed your post.');
      } else {
        const ongoing = (response.status >= 500 && data.code !== 'unconfigured') || response.status === 202 || ['processing','uncertain','in_progress'].includes(data.code);
        if (!ongoing) remember(key,null);
        if (data.code === 'reconnect' || data.code === 'unconfigured') status[channel] = {...conn,configured:data.code !== 'unconfigured',connected:false,targets:[]};
        if (data.code === 'community_reconnect') status[channel] = {...conn,communityPostsAuthorized:false};
        if (data.code === 'manual_photo') status[channel] = {...conn,communityPostsEnabled:false};
        if (data.code === 'review_target') void loadConnections();
        announce(data.error || (ongoing ? 'Please check this upload again in a moment.' : 'The platform declined the upload. Review the caption and destination.'));
      }
    } catch { announce('The platform’s confirmation could not be read. Check the upload status before trying again.'); }
    finally { clearTimeout(timeout); requestBusy = false; rerender('publish'); }
  }
  async function disconnect() {
    if (requestBusy) return;
    requestBusy = true;
    rerender();
    try {
      const response = await memberFetch('/api/social/connections/' + channel,{method:'DELETE',credentials:'same-origin',signal:lifetime.signal});
      if (!response.ok) throw Error('The connection could not be removed. Please try again.');
      status[channel] = {...connection(), connected:false,targets:[]};
      announce(providers[channel].label + ' disconnected.');
    } catch (error) { if (error.name !== 'AbortError') announce(error.message); }
    finally { requestBusy = false; rerender(); }
  }
  d.addEventListener('change',event => {
    if (event.target.name === 'share-destination' || event.target.name === 'youtube-format') {
      edits[draftKey()] = caption.value;
      if (event.target.name === 'share-destination') channel = event.target.value;
      else ytFormat = event.target.value;
      caption.value = edits[draftKey()] ?? (post.caption || '');
      announce('');
      render();
    } else if (event.target.id === 'sh-target') {
      selectedTargets[channel] = event.target.value;
      caption.value = edits[draftKey()] ?? (post.caption || '');
      announce('');
      render();
      Q('#sh-target')?.focus({preventScroll:true});
    }
  });
  caption?.addEventListener('input',() => { edits[draftKey()] = caption.value; syncInputs(); });
  d.addEventListener('click', async event => {
    if (event.target === d) {
      const box = d.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) d.close();
      return;
    }
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'close') d.close();
    if (action === 'copy' || action === 'copy-link') {
      const field = action === 'copy' ? caption : Q('#sh-link');
      const copied = await copyField(field);
      announce(copied ? (action === 'copy' ? 'Caption copied.' : 'Forum link copied.') : 'The text is selected. Use your device’s Copy command.');
    }
    if (action === 'clip') await makeClip();
    if (action === 'publish') await publish();
    if (action === 'disconnect') await disconnect();
    if (action === 'download' || action === 'jpeg') {
      const isClip = action !== 'jpeg' && isVideo();
      const toSave = isClip ? clip : file;
      if (toSave && !example && owned) {
        download(toSave, isClip ? clipURL : photoURL);
        announce('Download started. Choose ' + toSave.name + ' when the platform asks for a file.');
      }
    }
    if (action === 'native' && owned && canNative(mediaFile())) {
      const media = mediaFile();
      try {
        // Call the system picker synchronously from this click to preserve transient activation.
        const payload = {files:[media],text:caption.value.trim()};
        await navigator.share(navigator.canShare(payload) ? payload : {files:[media]});
        announce('File handed to your device’s share sheet. Finish in the app you chose.');
      } catch (error) { if (error.name !== 'AbortError') announce('Your device could not share the file. Use the download option.'); }
    }
  });
  d.addEventListener('close',() => {
    closed = true;
    lifetime.abort();
    d.querySelector('video')?.pause();
    urls.forEach(url => URL.revokeObjectURL(url));
    d.remove();
    if (active === d) { active = null; if (opener?.isConnected) opener.focus({preventScroll:true}); }
  },{once:true});
  if (!linkOnly) {
    render();
    void loadPhoto();
    if (owned) void loadConnections();
    if (returned.message) announce(returned.message);
  }
  return d;
}
