import {sessionChangeKey, signOutSession} from './entry/session-actions.js';

// The Worker verifies every member page and API. Recheck the current Google session before
// revealing a cached document or a document returning from another tab/account.
let sessionPage;
const accessErrors = new Set(['sign_in_required', 'onboarding_required', 'member_required']);

export async function memberFetch(resource, options = {}) {
  const response = await fetch(resource, {credentials:'same-origin', ...options});
  if (response.status === 401 || response.status === 403) {
    const denial = await response.clone().json().catch(() => ({}));
    if (accessErrors.has(denial.code) || (response.status === 401 && !denial.code)) {
      sessionPage?.returnToEntry();
      throw new DOMException('Your member session has changed.', 'AbortError');
    }
  }
  return response;
}

export function protectMemberPage({ready, beforeLeave} = {}) {
  if (sessionPage) throw new Error('A member check is already active on this page.');
  const sheet = document.createElement('dialog');
  sheet.id = 'member-check-panel';
  sheet.setAttribute('aria-labelledby','member-check-message');
  sheet.innerHTML = '<p id="member-check-message" role="status"></p><button type="button" class="btn light" hidden>Try again</button>';
  document.body.append(sheet);
  const note = sheet.querySelector('p');
  const retry = sheet.querySelector('button');
  let channel;
  try { channel = new BroadcastChannel(sessionChangeKey); } catch {}
  let request = null;
  let accountKey = '';
  let exiting = false;
  let signingOut = false;

  function cover(message = 'Checking your session…', action) {
    document.documentElement.setAttribute('data-member-checking','');
    note.textContent = message;
    retry.hidden = !action;
    retry.onclick = action || null;
    if (!document.hidden && !sheet.open) sheet.showModal();
  }
  function reveal() {
    if (sheet.open) sheet.close();
    document.documentElement.removeAttribute('data-member-checking');
    document.dispatchEvent(new Event('member:verified'));
  }
  function broadcast() {
    if (channel) channel.postMessage('check');
    else {
      // This is only an invalidation notice. Permissions come from /api/access/status.
      try { localStorage.setItem(sessionChangeKey, String(Date.now()) + Math.random()); } catch {}
    }
  }
  function stopCheck() {
    request?.abort();
    request = null;
  }
  async function leave(destination) {
    if (exiting) return;
    exiting = true;
    stopCheck();
    cover('Opening your session…');
    try { await beforeLeave?.(); }
    finally { if (destination) location.replace(destination); else location.reload(); }
  }
  function returnToEntry() {
    const from = location.pathname + location.search + location.hash;
    void leave('/welcome/?next=' + encodeURIComponent(from));
  }
  async function signOut() {
    if (signingOut || exiting) return;
    signingOut = true;
    stopCheck();
    cover('Signing out…');
    try {
      await signOutSession();
      await leave('/');
    } catch {
      signingOut = false;
      cover('The sign-out request could not be confirmed.', signOut);
    }
  }
  async function verify() {
    if (document.hidden || request || exiting || signingOut) return;
    cover();
    const run = new AbortController();
    request = run;
    try {
      const response = await fetch('/api/access/status', {
        credentials:'same-origin', cache:'no-store', headers:{Accept:'application/json'}, signal:run.signal
      });
      if (response.status === 401 || response.status === 403) { if (!run.signal.aborted) returnToEntry(); return; }
      if (!response.ok) throw new Error('access');
      const access = await response.json();
      if (run.signal.aborted || exiting || signingOut || document.hidden) return;
      if (access.role !== 'member' || !access.complete) { returnToEntry(); return; }
      if (typeof access.accountKey !== 'string' || !access.accountKey) throw new Error('identity');
      if (accountKey && accountKey !== access.accountKey) { await leave(); return; }
      const firstVisit = !accountKey;
      accountKey = access.accountKey;
      reveal();
      if (firstVisit) {
        broadcast();
        ready?.(access);
      }
    } catch (error) {
      if (!run.signal.aborted && !exiting) cover('Your session could not be checked. Check your connection and try again.', verify);
    } finally {
      if (request === run) request = null;
    }
  }
  function suspend() {
    if (exiting || signingOut) return;
    stopCheck();
    cover();
  }
  function invalidate() {
    if (exiting || signingOut) return;
    suspend();
    if (!document.hidden) void verify();
  }
  sheet.addEventListener('cancel', event => event.preventDefault());
  document.addEventListener('click', event => {
    if (!event.target.closest('button[data-member-signout]')) return;
    event.preventDefault();
    void signOut();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else void verify();
  });
  window.addEventListener('pagehide', () => {
    stopCheck();
    // Conceal the cached snapshot without trying to open a dialog on a departing document.
    document.documentElement.setAttribute('data-member-checking','');
  });
  window.addEventListener('pageshow', event => { if (event.persisted) invalidate(); });
  window.addEventListener('focus', () => { void verify(); });
  if (channel) channel.addEventListener('message', invalidate);
  else window.addEventListener('storage', event => { if (event.key === sessionChangeKey) invalidate(); });

  sessionPage = {returnToEntry};
  cover();
  void verify();
  return sessionPage;
}
