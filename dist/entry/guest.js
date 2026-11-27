import { esc, fieldIds, issues, prettyCoords, sampleDraft } from '/core.js';
import { icon } from '/icons.js';
import { signOutSession } from './session-actions.js';

const examples = {
  pothole: {
    title: 'Rain collecting in broken pavement',
    question: 'What can we tell about the hole from the photo?',
    reply: 'The jagged edge shows where the asphalt has broken away. The water hides the bottom, so the depth is still unknown.'
  },
  streetlight: {
    title: 'A closer look at a streetlight',
    question: 'Does the photo show whether the lamp still works?',
    reply: 'You can see the wire guard around the lamp. A nighttime observation would help confirm whether the light comes on.'
  },
  dumping: {
    title: 'Discarded furniture beside a wall',
    question: 'Which items would a collection crew need to pick up?',
    reply: 'There is a sofa, loose wood and several bags. Including the larger items in the description helps the crew plan the pickup.'
  },
  drain: {
    title: 'Debris caught at a storm drain',
    question: 'Where is the debris collecting?',
    reply: 'The sticks and plastic containers have gathered at the inlet. Water is pooling in the pavement around it.'
  }
};

const $ = id => document.getElementById(id);
const initialURL = new URL(location.href);
const allowedPages = new Set(['/', '/index.html', '/guest', '/guest/', '/forum', '/forum/', '/forum/index.html',
  '/forum/connections', '/forum/connections/', '/forum/connections/index.html', '/guest/index.html',
  '/reporter', '/reporter/', '/reporter/index.html']);
const defaultCategory = 'pothole';
const originalHash = initialURL.hash;
let checked = false;
let generation = 0;
let category = defaultCategory;

function viewFromURL(url) {
  const hash = url.hash.slice(1);
  const [prefix, kind, selected] = hash.split('/');
  if (prefix === 'examples') {
    if (['report', 'thread'].includes(kind) && fieldIds.includes(selected)) return {kind, category: selected};
    return {kind:'board'};
  }
  const post = url.searchParams.get('post');
  if (url.pathname.startsWith('/forum/connections')) return {kind:'board', locked:'connections'};
  if (post) {
    const key = fieldIds.find(item => post === 'example-' + item);
    return key ? {kind:'thread', category:key} : {kind:'board', locked:'thread'};
  }
  if (hash.startsWith('demo/')) {
    return {kind:'report', category:fieldIds.includes(kind) ? kind : defaultCategory};
  }
  if (hash === 'drafts' || hash.startsWith('draft/')) return {kind:'report', category:defaultCategory, locked:'drafts'};
  if (hash === 'report' || hash.startsWith('report/') || hash.startsWith('card/') || url.pathname.startsWith('/reporter')) {
    return {kind:'report', category:defaultCategory, locked:'report'};
  }
  return {kind:'board'};
}

function memberDestination(view) {
  // Keep the requested member thread or report when exploring samples on its guest landing page.
  const enteredAppPage = allowedPages.has(initialURL.pathname) && !initialURL.pathname.startsWith('/guest');
  const originalView = location.hash === originalHash && !originalHash.startsWith('#examples/');
  if (enteredAppPage && (viewFromURL(initialURL).locked || originalView)) {
    return initialURL.pathname + initialURL.search + originalHash;
  }
  if (view.kind === 'thread') return '/forum/?post=example-' + view.category;
  if (view.kind === 'report') return '/reporter/#demo/' + view.category;
  return '/forum/';
}

function upgradePath(view) {
  return '/welcome/?' + new URLSearchParams({upgrade:'1', next:memberDestination(view)});
}

function startPath() {
  const path = allowedPages.has(location.pathname) ? location.pathname + location.search + location.hash : '/';
  return '/welcome/?' + new URLSearchParams({next:path});
}

function issueTag(key) {
  return '<span class="issue-tag" data-issue="' + key + '">' + icon(issues[key].icon) + esc(issues[key].label) + '</span>';
}

function boardBody() {
  return '<ul class="sample-grid" aria-label="Sample photo threads">' + fieldIds.map(key =>
    '<li><article><a class="sample-card" href="#examples/thread/' + key + '" aria-label="' +
    esc('Open sample thread. ' + examples[key].title) + '"><div class="card-picture">' +
    '<img src="/assets/photos/' + key + '.webp" alt="' + esc(issues[key].alt) + '" decoding="async">' +
    issueTag(key) + '</div><h2>' + esc(examples[key].title) + '</h2>' +
    '<span class="card-action">' + icon('forum') + 'Read sample thread</span></a></article></li>'
  ).join('') + '</ul>';
}

function detailPhoto(key) {
  return '<figure class="detail-photo"><img src="/assets/photos/' + key + '.webp" alt="' + esc(issues[key].alt) +
    '" decoding="async"><figcaption>' + icon('camera') + 'Field photo</figcaption></figure>';
}

function threadBody(key) {
  const item = examples[key], issue = issues[key];
  return '<div class="detail-layout">' + detailPhoto(key) +
    '<div class="detail-copy"><section class="thread-intro"><h2>Field observation</h2>' +
    '<p>' + esc(issue.example.split(' Please ')[0]) + '</p></section>' +
    '<section class="thread-replies" aria-labelledby="sample-replies"><h2 id="sample-replies">Sample conversation</h2>' +
    '<div class="example-message"><h3>Question</h3><p>' + esc(item.question) + '</p></div>' +
    '<div class="example-message"><h3>Reply</h3><p>' + esc(item.reply) + '</p></div></section>' +
    '<a class="text-link" href="#examples/report/' + key + '">' + icon('file') + 'View this sample report</a></div></div>';
}

function reportBody(key) {
  const draft = sampleDraft(key);
  const categoryLinks = fieldIds.map(id => '<a class="issue-choice" data-issue="' + id + '" href="#examples/report/' +
    id + '"' + (id === key ? ' aria-current="true"' : '') + '>' + icon(issues[id].icon) + esc(issues[id].label) + '</a>').join('');
  return '<nav class="issue-choices" aria-label="Report example by issue">' + categoryLinks + '</nav>' +
    '<div class="detail-layout">' + detailPhoto(key) + '<section class="detail-copy ticket" aria-labelledby="ticket-subject">' +
    '<p class="ticket-label">' + icon('file') + 'Sample 311 ticket</p><h2 id="ticket-subject">' + esc(draft.subject) + '</h2>' +
    '<p class="ticket-description">' + esc(draft.description) + '</p><dl class="ticket-fields">' +
    '<div><dt>Issue type</dt><dd>' + esc(issues[key].label) + '</dd></div>' +
    '<div><dt>Example location</dt><dd>' + esc(draft.address) + '<small>Illustrative pin · ' +
    esc(prettyCoords(draft.coords)) + '</small></dd></div></dl><a class="text-link" href="#examples/thread/' + key +
    '">' + icon('forum') + 'Read the sample conversation</a></section></div>';
}

const memberActions = {
  report: 'To create a report with your own photo,',
  drafts: 'To open your saved drafts,',
  thread: 'To read this member thread,',
  connections: 'To manage publishing connections,'
};

function render(navigated = false) {
  if (!checked) return;
  const view = viewFromURL(new URL(location.href));
  if (view.category) category = view.category;
  const isReport = view.kind === 'report', isThread = view.kind === 'thread';
  const title = isReport ? 'Sample reports' : isThread ? examples[category].title : 'Neighborhood board';
  const summary = isReport ? 'See how a field photo becomes a request a city crew can act on.' :
    isThread ? 'A sample thread from the neighborhood board.' :
    'Explore four field photos and the conversations they can start.';
  $('view-heading').innerHTML = '<h1 id="guest-title" tabindex="-1">' + esc(title) + '<span>.</span></h1><p>' + esc(summary) + '</p>';
  const memberLink = upgradePath(view);
  $('member-link').href = memberLink;
  const notice = $('protected-context');
  notice.hidden = !view.locked;
  notice.replaceChildren();
  if (view.locked) {
    const signIn = document.createElement('a');
    signIn.href = memberLink;
    signIn.textContent = 'sign in with Google';
    notice.append(memberActions[view.locked] + ' ', signIn, '.');
  }
  $('report-tab').href = '#examples/report/' + category;
  for (const [id, current] of [['board-tab', !isReport], ['report-tab', isReport]]) {
    const tab = $(id);
    if (current) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('view-content').setAttribute('aria-labelledby', 'guest-title');
  $('view-content').innerHTML = isReport ? reportBody(category) : isThread ? threadBody(category) : boardBody();
  document.title = title + ' · Guest preview · Spotfix';
  if (navigated) $('guest-title').focus();
}

function showSessionMessage(message, retry = false) {
  checked = false;
  $('guest-app').hidden = true;
  $('guest-status').hidden = false;
  $('status-message').textContent = message;
  $('retry-session').hidden = !retry;
}

async function verify() {
  const run = ++generation;
  showSessionMessage('Opening guest preview…');
  try {
    const response = await fetch('/api/access/status', {credentials:'same-origin', cache:'no-store', headers:{Accept:'application/json'}});
    if (!response.ok) throw new Error();
    const session = await response.json();
    if (run !== generation) return;
    if (session.role !== 'guest' || !session.complete) {
      const next = session.role === 'member' && session.complete ? memberDestination(viewFromURL(new URL(location.href))) : startPath();
      location.replace(next);
      return;
    }
    checked = true;
    render();
    $('guest-status').hidden = true;
    $('guest-app').hidden = false;
  } catch {
    if (run === generation) showSessionMessage('Your guest session could not be loaded. Check your connection and try again.', true);
  }
}

$('retry-session').onclick = verify;
$('exit-guest').onclick = async () => {
  const button = $('exit-guest');
  button.disabled = true;
  $('action-status').hidden = true;
  try {
    await signOutSession();
    location.replace('/');
  } catch {
    $('action-status').textContent = 'Your guest session could not be closed. Try Exit guest mode again.';
    $('action-status').hidden = false;
    button.disabled = false;
  }
};

window.addEventListener('hashchange', () => {
  if (location.hash !== '#guest-main') render(true);
});
window.addEventListener('pagehide', () => {
  ++generation;
  showSessionMessage('Checking access…');
});
window.addEventListener('pageshow', event => { if (event.persisted) void verify(); });
void verify();
