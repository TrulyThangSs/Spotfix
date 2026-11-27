import { memberFetch, protectMemberPage } from '../../member-session.js';
import { esc } from '../../core.js';

const destinations = {
  facebook: {name: 'Facebook', description: 'Publish a photo and caption to a Facebook Page you manage.', groups: ['meta']},
  instagram: {name: 'Instagram', description: 'Publish photos to a Business or Creator account linked to a Facebook Page.', groups: ['meta', 'staging']},
  x: {name: 'X', description: 'Attach your photo to a post on your X account.', groups: ['x']},
  youtube: {name: 'YouTube', description: 'Upload a private video made from your photo. Approved Community Posts pilot projects can also publish a still photo.', groups: ['youtube']}
};
const services = {
  meta: {
    title: 'Meta app', portal: 'Meta for Developers', url: 'https://developers.facebook.com/apps/',
    help: 'Create a Facebook Login for Business app. Register the callback for each destination you use.',
    fields: [
      ['META_APP_ID', 'App ID'], ['META_APP_SECRET', 'App secret', 'secret'],
      ['FACEBOOK_CONFIG_ID', 'Facebook login configuration ID', 'optional'], ['INSTAGRAM_CONFIG_ID', 'Instagram login configuration ID', 'optional']
    ]
  },
  staging: {
    title: 'Instagram photo transfer', portal: 'Cloudflare R2 setup', url: 'https://developers.cloudflare.com/r2/api/tokens/',
    help: 'Instagram needs a temporary link to fetch each JPEG. Create a private R2 bucket in the default jurisdiction and an Object Read & Write key scoped to that bucket. Set a one-day expiry for social-exports/.',
    fields: [['SOCIAL_R2_ACCOUNT_ID', 'Cloudflare account ID'], ['SOCIAL_R2_BUCKET', 'Bucket name'],
      ['SOCIAL_R2_ACCESS_KEY_ID', 'R2 access key ID'], ['SOCIAL_R2_SECRET_ACCESS_KEY', 'R2 secret access key', 'secret']]
  },
  x: {
    title: 'X app', portal: 'X Developer Console', url: 'https://console.x.com/',
    help: 'Enable OAuth 2.0 for a confidential web app, allow read and write access, and register the callback below. Your developer plan must allow media uploads and posts.',
    fields: [['X_CLIENT_ID', 'OAuth 2.0 client ID'], ['X_CLIENT_SECRET', 'Client secret', 'secret']]
  },
  youtube: {
    title: 'Google Cloud app', portal: 'Google Cloud credentials', url: 'https://console.cloud.google.com/apis/credentials',
    help: 'Enable YouTube Data API v3, configure consent, and create a Web application OAuth client. Add the callback below as an authorized redirect URI.',
    fields: [['GOOGLE_CLIENT_ID', 'OAuth client ID'], ['GOOGLE_CLIENT_SECRET', 'Client secret', 'secret']]
  }
};
const permissionHelp = {
  facebook: 'Request pages_show_list, pages_read_engagement, and pages_manage_posts.',
  instagram: 'Request pages_show_list, pages_read_engagement, instagram_basic, and instagram_content_publish.'
};
const root = document.getElementById('connections-root');
const status = document.getElementById('settings-status');
const boardLink = document.getElementById('board-link');
const params = new URL(location.href).searchParams;
const post = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(params.get('post') || '') ? params.get('post') : '';
const returned = params.get('connection');
let selected = Object.hasOwn(destinations, params.get('social')) ? params.get('social') : 'facebook';
let settings, accounts;
let busy = false;
if (post) { boardLink.href = '/forum/?post=' + encodeURIComponent(post); boardLink.textContent = 'Back to post'; }

function updateURL() {
  const next = new URL('/forum/connections/', location.origin);
  next.searchParams.set('social', selected);
  if (post) next.searchParams.set('post', post);
  history.replaceState(null, '', next);
}
function authURL(community = false) {
  const dest = new URL('/api/social/connect/' + selected, location.origin);
  if (post) dest.searchParams.set('post', post);
  if (community) dest.searchParams.set('format', 'community-photo');
  return dest.href;
}
function label(connection) {
  if (connection.connected) return 'Connected';
  return connection.configured ? 'Ready to connect' : 'Setup needed';
}
async function api(path, options) {
  const res = await memberFetch(path, {cache: 'no-store', ...options});
  const result = await res.json();
  if (!res.ok) { const error = new Error(result.error || 'The settings could not be loaded.'); error.status = res.status; throw error; }
  return result;
}
async function load() {
  [settings, accounts] = await Promise.all([api('/api/social/settings'), api('/api/social/status')]);
  render();
}
async function show(initial = false) {
  try {
    await load();
    let note = '';
    if (initial && returned) {
      if (returned === 'connected' && accounts.providers[selected].connected) note = destinations[selected].name + ' is connected.';
      else if (returned === 'cancelled') note = 'Account authorization was cancelled.';
      else if (returned === 'error') note = 'Authorization could not finish. Check the app permissions and selected account, then connect again.';
    }
    status.textContent = note;
    updateURL();
    return true;
  } catch (error) {
    if (error.name === 'AbortError') return;
    status.textContent = 'Your publishing settings could not be loaded.';
    root.innerHTML = '<button class="btn light" type="button" data-action="retry">Try again</button>';
  }
}

function nav() {
  return '<nav class="service-menu" aria-label="Publishing destinations">' +
    Object.entries(destinations).map(([id, provider]) => '<button type="button" data-destination="' + id +
      '" aria-pressed="' + (id === selected) + '"><span>' + provider.name + '</span><small>' +
      label(accounts.providers[id]) + '</small></button>').join('') + '</nav>';
}
function callbackField() {
  const callback = location.origin + '/api/social/callback/' + selected;
  return '<label class="callback-label" for="callback-url">OAuth callback URL</label>' +
    '<div class="callback"><input id="callback-url" type="text" readonly value="' + esc(callback) + '">' +
    '<button type="button" data-action="copy" class="btn light">Copy</button></div>';
}
function formMarkup(name) {
  const service = services[name];
  const saved = settings.services[name];
  const fields = service.fields.map(([field, label, kind]) => {
    const personal = saved.personalFields.includes(field);
    const required = kind !== 'optional' && !personal && !saved.hostConfigured;
    const clear = personal && kind === 'optional' ? '<label class="clear-field"><input type="checkbox" name="clear-' + field + '"> Remove this ID</label>' : '';
    return '<div><label>' + esc(label) + (kind === 'optional' ? ' <small>Optional</small>' : '') +
      '<input type="' + (kind === 'secret' ? 'password' : 'text') + '" name="' + field + '" maxlength="1024"' +
      ' autocomplete="off" autocapitalize="none" spellcheck="false"' + (required ? ' required' : '') +
      (personal ? ' placeholder="Saved"' : '') + '></label>' + clear + '</div>';
  }).join('');
  let extra = '';
  if (name === 'youtube') {
    extra = '<label class="pilot-check"><input type="checkbox" name="YOUTUBE_COMMUNITY_POSTS"' + (settings.communityPosts ? ' checked' : '') +
      '> My Google Cloud project has approval for YouTube’s Community Posts pilot.</label>';
  }
  const button = saved.revision ? 'Save changes' : 'Save app settings';
  const note = saved.needsReplacement ? 'Your stored settings need to be replaced or removed.' :
    saved.revision ? 'Blank fields keep their saved values. Changing credentials requires reconnecting the account.' :
    saved.hostConfigured ? 'This site supplies app credentials. You can use your own developer app here.' : '';
  return '<details data-group="' + name + '"' + (!saved.complete || saved.needsReplacement ? ' open' : '') + '><summary>' + service.title + ' settings</summary>' +
    '<p>' + esc(service.help) + (name === 'meta' ? ' ' + esc(permissionHelp[selected]) : '') + ' <a class="inline-link" href="' + service.url +
    '" target="_blank" rel="noopener noreferrer">' + service.portal + '</a></p>' + (name === 'staging' ? '' : callbackField()) +
    (note ? '<p class="job-note">' + esc(note) + '</p>' : '') +
    '<form data-service="' + name + '" method="post" autocomplete="off"><div class="credential-grid">' + fields + extra + '</div>' +
    '<p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit"' +
    (settings.encryptionReady ? '' : ' disabled') + '>' + button + '</button>' +
    (saved.revision ? '<button type="button" class="quiet-action danger" data-action="remove">Remove my settings</button>' : '') +
    '</div></form></details>';
}
function render() {
  const dest = destinations[selected], account = accounts.providers[selected];
  let actions = '';
  if (account.configured) {
    const name = account.connected ? 'Reconnect ' + dest.name : 'Connect ' + dest.name;
    actions += '<a class="btn primary" target="_top" href="' + esc(authURL()) + '">' + name + '</a>';
    if (selected === 'youtube' && account.communityPostsEnabled && !account.communityPostsAuthorized) {
      actions += '<a class="btn light" target="_top" href="' + esc(authURL(true)) + '">Authorize Community photos</a>';
    }
    if (account.connected) actions += '<button type="button" class="quiet-action" data-action="disconnect">Disconnect account</button>';
  }
  const summary = account.connected ? 'Connected to ' + (account.label || dest.name) + '.' : account.configured ?
    'Your app is ready. Authorize the account you want to publish to.' : 'Complete the app settings below to enable direct publishing.';
  root.innerHTML = '<div class="connections-layout">' + nav() + '<section class="settings-card" aria-labelledby="provider-title">' +
    '<h2 class="settings-title" id="provider-title">' + dest.name + '</h2><p>' + esc(dest.description) + '</p><p>' + esc(summary) + '</p>' +
    (actions ? '<div class="account-actions">' + actions + '</div>' : '') +
    (!settings.encryptionReady ? '<p class="settings-alert">The site owner needs to enable secure credential storage before app credentials can be saved.</p>' : '') +
    dest.groups.map(formMarkup).join('') + '</section></div>';
}
function lock(value) {
  busy = value;
  root.inert = value;
  root.setAttribute('aria-busy', String(value));
}
async function commit(form, remove) {
  if (busy) return;
  const service = form.dataset.service;
  const saved = settings.services[service];
  const problem = form.querySelector('.form-error');
  const values = {};
  if (!remove) {
    for (const [field, , kind] of services[service].fields) {
      const value = form.elements.namedItem(field).value.trim();
      if (kind === 'optional' && form.elements.namedItem('clear-' + field)?.checked) values[field] = '';
      else if (value) values[field] = value;
    }
    if (service === 'youtube') {
      const chosen = form.elements.namedItem('YOUTUBE_COMMUNITY_POSTS').checked;
      if (chosen !== settings.communityPosts || chosen && Object.keys(values).length) values.YOUTUBE_COMMUNITY_POSTS = chosen;
    }
    if (!Object.keys(values).length) { problem.textContent = 'Enter a new value to save a change.'; return; }
  }
  lock(true);
  problem.textContent = '';
  try {
    await api('/api/social/settings/' + service, {
      method: remove ? 'DELETE' : 'PUT', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({revision: saved.revision, values})
    });
    form.reset();
    if (!await show()) return;
    status.textContent = remove ? 'Your app settings were removed.' : 'App settings saved. Authorize the destination you want to use.';
    const focus = root.querySelector('.account-actions a') || root.querySelector('[data-group="' + service + '"] summary');
    lock(false);
    focus?.focus();
  } catch (error) {
    if (error.name === 'AbortError') return;
    problem.textContent = error.message || 'Your settings could not be saved.';
  } finally { lock(false); }
}
root.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target.closest('form[data-service]');
  if (form) void commit(form, false);
});
root.addEventListener('input', event => {
  if (event.target.name === 'GOOGLE_CLIENT_ID' && event.target.value) {
    event.target.form.elements.namedItem('YOUTUBE_COMMUNITY_POSTS').checked = false;
  }
});
root.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || busy) return;
  const destination = button.dataset.destination;
  if (Object.hasOwn(destinations, destination)) {
    if (selected === destination) return;
    selected = destination;
    status.textContent = '';
    updateURL();
    render();
    root.querySelector('[data-destination="' + selected + '"]').focus();
    return;
  }
  switch (button.dataset.action) {
    case 'copy': {
      const input = document.getElementById('callback-url');
      try { await navigator.clipboard.writeText(input.value); status.textContent = 'Callback URL copied.'; }
      catch { input.focus(); input.select(); status.textContent = 'Callback URL selected. Use your device’s Copy command.'; }
      break;
    }
    case 'retry': await show(); break;
    case 'remove':
      if (window.confirm('Remove your saved ' + services[button.form.dataset.service].title + ' settings and disconnect the affected accounts?')) {
        await commit(button.form, true);
      }
      break;
    case 'disconnect':
      lock(true);
      try {
        await api('/api/social/connections/' + selected, {method: 'DELETE'});
        if (await show()) status.textContent = destinations[selected].name + ' disconnected.';
      } catch (error) {
        if (error.name !== 'AbortError') status.textContent = 'The account could not be disconnected. Try again.';
      } finally { lock(false); }
      break;
  }
});
window.addEventListener('pagehide', () => { for (const form of root.querySelectorAll('form')) form.reset(); });
protectMemberPage({ready:() => { void show(true); }, beforeLeave() {
  root.replaceChildren();
  settings = accounts = undefined;
  status.textContent = '';
}});
