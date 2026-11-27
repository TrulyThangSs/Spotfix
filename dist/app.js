import {protectMemberPage} from './member-session.js';
import {selectDraftAccount, finishDraftWrites} from './storage.js';
import {fillIcons} from './icons.js';
import {esc, setupInfoDialog} from './ui.js';

const get = id => document.getElementById(id);
const dialog = setupInfoDialog();
fillIcons();
let ready = false;
let toastTimer;
let reporter;
let navigation = 0;

function notify(message) {
  const toast = get('toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('visible', Boolean(message));
  if (message) toastTimer = setTimeout(() => toast.classList.remove('visible'), 4700);
}

function showSelectable(value) {
  dialog('Copy your ticket', '<p>Select and copy the text below.</p><textarea class="copy-fallback" id="copy-fallback" readonly></textarea>');
  const input = get('copy-fallback');
  input.value = value;
  input.focus();
  input.select();
}

function showPhoto(src, alt) {
  dialog('Issue photo', '<img class="expanded-photo" src="' + esc(src) + '" alt="' + esc(alt) + '">');
}

async function openReport() {
  if (!ready) return;
  const request = ++navigation;
  const fragment = location.hash.slice(1);
  const route = fragment && fragment !== 'inspector' ? fragment : 'report';
  if (!/^(?:report|demo|drafts)(?:\/|$)/.test(route)) {
    location.replace('/' + location.search + location.hash);
    return;
  }
  notify('');
  try {
    reporter ??= await import('./reporter.js');
    if (ready && request === navigation) await reporter.enterWorkspace(route, {notify, showSelectable, showPhoto});
  } catch {
    if (ready && request === navigation) notify('The reporter could not open. Reload the page to try again.');
  }
}

async function leaveReporter() {
  ready = false;
  ++navigation;
  reporter?.leaveWorkspace();
  await finishDraftWrites();
}

document.querySelector('.skip-link').onclick = event => {
  event.preventDefault();
  get('inspector').focus();
};
window.addEventListener('hashchange', openReport);
for (const link of document.querySelectorAll('.map-header a')) {
  link.addEventListener('click', async event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Keep the editor intact if the browser later restores this page with Back.
    try {
      await reporter?.flushCurrentDraft();
      await finishDraftWrites();
    } finally {
      location.assign(link.href);
    }
  });
}
protectMemberPage({
  ready(access) {
    selectDraftAccount(access.accountKey, access.canImportDeviceDrafts === true);
    ready = true;
    openReport();
  },
  beforeLeave: leaveReporter
});
