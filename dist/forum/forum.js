import { fillIcons } from '../icons.js';
import { memberFetch, protectMemberPage } from '../member-session.js';
import { startTour } from './tour.js';

const get = id => document.getElementById(id);
const root = get('board-root');
const pending = get('board-loading');
const account = get('account-dialog');
const form = get('account-form');
const accountButton = get('open-account');
const tourButton = get('replay-tour');
let member = null, board = null, tour = null, version = 0, noticeTimer;
let pendingLocation = true;
fillIcons();

function notice(message) {
  const status = get('forum-status');
  clearTimeout(noticeTimer);
  status.textContent = message;
  status.hidden = false;
  noticeTimer = setTimeout(() => { status.hidden = true; }, 5000);
}
function updateHeader() {
  accountButton.textContent = member.name.trim().split(/\s+/u).slice(0,2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase();
  accountButton.title = member.name + ' · Account and profile';
  accountButton.hidden = tourButton.hidden = false;
  document.body.setAttribute('data-member','');
}
async function writeProfile(data) {
  const response = await memberFetch('/api/forum/profile', {
    method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Your profile could not be saved. Try again.');
  return result.profile;
}
accountButton.onclick = () => {
  if (!member) return;
  get('account-name').value = member.name;
  get('account-area').value = member.area || '';
  form.querySelector('.f-form-error').textContent = '';
  if (!account.open) account.showModal();
  get('account-name').focus();
};
account.querySelector('.f-close').onclick = () => account.close();
form.onsubmit = async event => {
  event.preventDefault();
  const button = form.querySelector('[type=submit]');
  if (!member || button.disabled) return;
  button.disabled = true;
  try {
    const profile = await writeProfile({name:get('account-name').value, area:get('account-area').value});
    if (!member) return;
    Object.assign(member,profile);
    updateHeader();
    board?.refreshAuthor();
    account.close();
    notice('Profile saved.');
    accountButton.focus();
  } catch (error) { if (error.name !== 'AbortError') form.querySelector('.f-form-error').textContent = error.message; }
  finally { button.disabled = false; }
};
function runTour(whenFinished) {
  if (tour || !board || !member || root.hidden || document.querySelector('dialog[open]')) return false;
  const mounted = board;
  tour = startTour(mounted, completed => {
    tour = null;
    if (!completed || board !== mounted || !member) return;
    if (!member.tourDone) {
      const current = member;
      void writeProfile({tourDone:true}).then(profile => { current.tourDone = profile.tourDone; })
        .catch(error => { if (error.name !== 'AbortError' && member === current) notice('Your tour preference could not be saved.'); });
    }
    whenFinished?.();
  });
  return true;
}
tourButton.onclick = () => runTour();

function openInitialLocation() {
  if (!pendingLocation || !board || document.hidden || document.documentElement.hasAttribute('data-member-checking')) return;
  pendingLocation = false;
  const url = new URL(location.href);
  const requested = url.searchParams.get('tour') === '1';
  if (requested) {
    url.searchParams.delete('tour');
    history.replaceState(history.state,'',url);
  }
  const oauthReturn = url.searchParams.has('social') && url.searchParams.has('connection');
  if (!requested || oauthReturn || !runTour(board.openLinkedThread)) board.openLinkedThread();
}
document.addEventListener('member:verified', openInitialLocation);

async function openBoard() {
  const current = ++version;
  get('board-retry').hidden = true;
  get('loading-note').textContent = 'Opening the neighborhood board…';
  try {
    const [response, {mountBoard}, {openShare}] = await Promise.all([
      memberFetch('/api/forum/session', {cache:'no-store', headers:{Accept:'application/json'}}),
      import('./board.js'), import('./share.js')
    ]);
    if (!response.ok) throw new Error('session');
    const session = await response.json();
    if (current !== version) return;
    if (!session.authenticated || !session.profile) { memberPage.returnToEntry(); return; }
    member = session.profile;
    updateHeader();
    pending.hidden = true;
    root.hidden = false;
    board = mountBoard(root, {profile:member, share:openShare});
    openInitialLocation();
  } catch (error) {
    if (current !== version || error.name === 'AbortError') return;
    board?.destroy();
    board = null;
    root.hidden = true;
    pending.hidden = false;
    get('loading-note').textContent = 'The board could not open. Check your connection and try again.';
    get('board-retry').hidden = false;
  }
}
get('board-retry').onclick = openBoard;
const memberPage = protectMemberPage({ready:openBoard, beforeLeave() {
  ++version;
  member = null;
  tour?.cancel();
  board?.destroy();
  board = null;
  for (const modal of document.querySelectorAll('dialog[open]:not(#member-check-panel)')) modal.close();
  form.reset();
  root.replaceChildren();
}});
