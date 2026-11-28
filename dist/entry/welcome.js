import { startTour } from '../forum/tour.js';

const get = id => document.getElementById(id);
const panels = ['loading', 'account', 'report', 'board'];
const steps = {account: 1, report: 2, board: 3};
const pictures = {
  account: {src: '/forum/assets/block-walk.webp', alt: 'A hand holds a phone over cracked pavement on a tree-lined street.', context: 'Field example', caption: 'Photographing a sidewalk issue'},
  report: {src: '/assets/photos/pothole.webp', alt: 'Rainwater sits in a pothole surrounded by broken asphalt.', context: 'Sample report', caption: 'Broken pavement after rain'},
  board: {src: '/assets/photos/streetlight.webp', alt: 'A streetlight with a visible mesh lamp cover against the sky.', context: 'Sample thread', caption: 'A closer look at a streetlight'}
};
const routes = new Map([
  ['/reporter', '/reporter/'], ['/reporter/', '/reporter/'], ['/reporter/index.html', '/reporter/'],
  ['/', '/'], ['/index.html', '/'], ['/forum', '/forum/'], ['/forum/', '/forum/'], ['/forum/index.html', '/forum/'],
  ['/forum/connections', '/forum/connections/'], ['/forum/connections/', '/forum/connections/'],
  ['/forum/connections/index.html', '/forum/connections/'], ['/guest', '/guest/'], ['/guest/', '/guest/'], ['/guest/index.html', '/guest/']
]);

function safeRoute(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.length > 4096 ||
      /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  const url = new URL(value, location.origin);
  const path = routes.get(url.pathname);
  return url.origin === location.origin && path ? path + url.search + url.hash : null;
}

const welcomeRoutes = new Set(['/welcome', '/welcome/', '/welcome/index.html', '/entry/', '/entry/welcome.html']);
function destination() {
  const current = new URL(location.href);
  if (!welcomeRoutes.has(current.pathname)) {
    return safeRoute(current.pathname + current.search + current.hash) || '/reporter/';
  }
  const target = new URL(safeRoute(current.searchParams.get('next')) || '/reporter/', current.origin);
  // A server redirect cannot see a fragment. Browsers may carry a reporter fragment to the welcome URL.
  if (['/', '/reporter/'].includes(target.pathname) && !target.hash && current.hash) {
    target.hash = current.hash;
  }
  return target.pathname + target.search + target.hash;
}

function enter(path = returnTo) {
  const url = new URL(safeRoute(path) || '/reporter/', location.origin);
  // A fragment-only navigation keeps the current document. Fetch the authorized application anew.
  if (url.pathname === location.pathname && url.search === location.search) {
    if (url.hash !== location.hash) history.replaceState(null, '', url.pathname + url.search + url.hash);
    location.reload();
  } else {
    location.replace(url.pathname + url.search + url.hash);
  }
}

const returnTo = destination();
const upgrade = welcomeRoutes.has(location.pathname) &&
  new URLSearchParams(location.search).get('upgrade') === '1';
const setup = welcomeRoutes.has(location.pathname) &&
  new URLSearchParams(location.search).get('setup') === '1';
let access = null;
let phase = 'loading';
let busy = false;
let googleAttempt = 0;
let googleSize = null;
let buttonCheck = 0;
let sdkPromise = null;
let firebasePopup = null;
let nameEdited = false;

async function api(endpoint, method = 'GET', body) {
  const options = {method, credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json'}};
  if (method !== 'GET') {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body || {});
  }
  const response = await fetch('/api/access/' + endpoint, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = typeof data?.error === 'string' ? data.error : data?.message;
    const error = new Error(message || 'Spotfix could not complete that request. Please try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

async function updatedStatus(response) {
  if (response && ['none', 'guest', 'member'].includes(response.role)) return response;
  return api('status');
}

function setBusy(value) {
  busy = value;
  for (const id of ['choose-guest', 'resume-member', 'change-account', 'finish', 'preview-tour', 'back-to-report', 'back-to-account', 'to-board', 'retry-google']) {
    get(id).disabled = value;
  }
  get('config-form').querySelector('button').disabled = value;
  get('google-button').inert = value;
}
function feedback(message = '') { get('action-feedback').textContent = message; }

function stopGoogle() {
  googleAttempt++;
  googleSize?.disconnect();
  googleSize = null;
  clearTimeout(buttonCheck);
}

function showPanel(next, focusHeading = true) {
  if (next !== 'account') stopGoogle();
  phase = next;
  for (const panel of panels) get(panel + '-panel').hidden = panel !== next;
  get('entry-progress').hidden = next === 'loading';
  feedback();
  if (next === 'loading') return;
  get('step-count').textContent = 'Step ' + steps[next] + ' of 3';
  document.querySelectorAll('.progress-marks i').forEach((mark, i) => mark.classList.toggle('active', i < steps[next]));
  const picture = pictures[next];
  const photo = get('art-photo');
  if (photo.getAttribute('src') !== picture.src) photo.src = picture.src;
  photo.alt = picture.alt;
  get('art-context').textContent = picture.context;
  get('art-caption').textContent = picture.caption;
  get('sample-reply').hidden = next !== 'board';
  if (focusHeading) get(next + '-heading').focus({preventScroll: false});
}

function googleLibrary() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (sdkPromise) return sdkPromise;
  const pending = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    function finish(error) {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      if (error) { script.remove(); reject(error); }
      else resolve(window.google.accounts.id);
    }
    const failed = () => finish(new Error('Google sign-in could not load. Check your connection and allow the Google sign-in window, or continue as a guest.'));
    const timer = setTimeout(failed, 12000);
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.onload = () => window.google?.accounts?.id ? finish() : failed();
    script.onerror = failed;
    document.head.append(script);
  });
  sdkPromise = pending;
  pending.catch(() => { if (sdkPromise === pending) sdkPromise = null; });
  return pending;
}

function googleFailure(message) {
  stopGoogle();
  get('google-button').replaceChildren();
  get('google-note').textContent = message;
  get('retry-google').hidden = false;
}

async function verifyGoogle(readCredential, attempt) {
  if (busy || phase !== 'account' || googleAttempt !== attempt) return;
  setBusy(true);
  try {
    const credential = await readCredential();
    if (!credential) throw new Error('Google did not return a sign-in credential. Please try again.');
    get('google-note').textContent = 'Verifying your Google account…';
    access = await updatedStatus(await api('google', 'POST', {credential}));
    if (access.role !== 'member') throw new Error('Google sign-in did not finish. Please try again.');
    nameEdited = false;
    showAccess(true);
  } catch (error) {
    if (error.code === 'auth/popup-closed-by-user') {
      get('google-note').textContent = 'The Google window was closed. Select Continue with Google to try again.';
    } else if (error.code === 'auth/popup-blocked') {
      get('google-note').textContent = 'Allow pop-ups for Spotfix and select Continue with Google again.';
    } else {
      googleFailure(error.code?.startsWith('auth/') ? 'Google sign-in is unavailable. Retry or continue as a guest.' :
        error.message || 'Google sign-in expired. Retry to start a new sign-in.');
    }
  } finally { setBusy(false); }
}

async function firebaseGooglePopup(config) {
  const [appSdk, authSdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js')
  ]);
  const auth = authSdk.initializeAuth(appSdk.initializeApp(config), {
    persistence: authSdk.inMemoryPersistence,
    popupRedirectResolver: authSdk.browserPopupRedirectResolver
  });
  const provider = new authSdk.GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});
  await auth.authStateReady();
  return async () => {
    // Start the browser challenge without waiting before opening the OAuth popup.
    const challenge = api('challenge', 'POST').then(() => null, error => error);
    const result = await authSdk.signInWithPopup(auth, provider);
    try {
      const error = await challenge;
      if (error) throw error;
      return await result.user.getIdToken();
    } finally { await authSdk.signOut(auth).catch(() => {}); }
  };
}

async function startGoogle() {
  stopGoogle();
  const attempt = googleAttempt;
  const slot = get('google-button');
  const note = get('google-note');
  slot.replaceChildren();
  get('retry-google').hidden = true;
  if (!access.googleClientId && !access.firebaseGoogle) {
    const unavailable = document.createElement('button');
    unavailable.type = 'button';
    unavailable.disabled = true;
    unavailable.className = 'unavailable-google';
    unavailable.textContent = 'Continue with Google';
    slot.append(unavailable);
    note.textContent = access.canConfigure ? 'Set up Google sign-in below to enable member accounts.' : 'The site owner is setting up Google sign-in.';
    return;
  }
  note.textContent = 'Loading Google sign-in…';
  try {
    if (access.firebaseGoogle) {
      firebasePopup ??= firebaseGooglePopup(access.firebaseGoogle).catch(error => {
        firebasePopup = null;
        throw error;
      });
      const open = await firebasePopup;
      if (attempt !== googleAttempt || phase !== 'account') return;
      const button = get('firebase-google-button').content.firstElementChild.cloneNode(true);
      button.onclick = () => {
        if (busy) return;
        note.textContent = 'Opening Google sign-in…';
        void verifyGoogle(open, attempt);
      };
      slot.append(button);
      note.textContent = '';
      return;
    }
    const [google, challenge] = await Promise.all([googleLibrary(), api('challenge', 'POST')]);
    if (attempt !== googleAttempt || phase !== 'account') return;
    if (!challenge.nonce) throw new Error('A sign-in request could not be started. Please retry.');
    google.initialize({
      client_id: access.googleClientId, nonce: challenge.nonce, ux_mode: 'popup', auto_select: false,
      button_auto_select: false, use_fedcm_for_button: true, callback: result => verifyGoogle(() => result?.credential, attempt)
    });
    let width = 0;
    function drawButton() {
      const nextWidth = Math.min(400, Math.floor(slot.getBoundingClientRect().width));
      if (attempt !== googleAttempt || !nextWidth || nextWidth === width) return;
      width = nextWidth;
      slot.replaceChildren();
      google.renderButton(slot, {type: 'standard', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'left', theme: 'outline', width});
    }
    drawButton();
    if (window.ResizeObserver) {
      googleSize = new ResizeObserver(drawButton);
      googleSize.observe(slot);
    }
    note.textContent = '';
    buttonCheck = setTimeout(() => {
      if (attempt === googleAttempt && phase === 'account' && !slot.querySelector('iframe, [role="button"], button')) {
        googleFailure('The Google button could not open in this browser. Retry or continue as a guest.');
      }
    }, 5000);
  } catch (error) {
    if (phase === 'account' && attempt === googleAttempt) googleFailure(error.message || 'Google sign-in is unavailable. Please retry.');
  }
}

function showAccount(focus) {
  showPanel('account', focus);
  const member = access.role === 'member';
  const returningGuest = access.role === 'guest' && access.complete;
  get('account-heading').innerHTML = returningGuest && upgrade ? 'Make it <em>your account.</em>' : 'Welcome to <em>Spotfix.</em>';
  get('account-description').textContent = member
    ? 'Your Google account is connected. Continue the introduction or choose a different account.'
    : returningGuest && upgrade ? 'Sign in with Google to create reports and join neighborhood conversations.'
      : 'Turn a neighborhood photo into a 311 report or a conversation. Choose how you’d like to begin.';
  get('google-option').hidden = member;
  get('choose-guest').hidden = member;
  get('choose-guest').textContent = returningGuest ? 'Back to guest preview' : 'Continue as guest';
  get('guest-description').hidden = member;
  get('resume-member').hidden = !member;
  get('change-account').hidden = !member;
  get('google-setup').hidden = !access.canConfigure;
  get('setup-label').textContent = access.googleClientId ? 'Edit Google sign-in setup' : 'Set up Google sign-in';
  get('client-id').value = access.canConfigure ? (access.googleClientId || '') : '';
  get('setup-origin').textContent = location.origin;
  if (!member) void startGoogle();
}

function showReport(focus = true) {
  get('report-description').textContent = access.role === 'guest'
    ? 'Explore a sample photo and see how it becomes a city-ready description. In the guest preview you can read field examples and sample reports.'
    : 'Choose a photo, check the issue type and location, then review the ticket before sending it to your city.';
  showPanel('report', focus);
}

function showBoard(focus = true) {
  const member = access.role === 'member';
  get('board-description').textContent = member
    ? 'Post a photo, follow its replies, and save the thread. Choose the name neighbors will see beside your photos and comments.'
    : 'Guests can read sample threads. Sign in with Google to see community posts, post or reply, save updates, connect accounts, or send a report.';
  get('profile-fields').hidden = !member;
  get('display-name').required = member;
  if (member && !nameEdited) {
    get('display-name').value = access.profile?.name || '';
    get('neighborhood').value = access.profile?.area || '';
  }
  showPanel('board', focus);
}

function resumeIntroduction(focus = true) {
  if (access.introStage === 'board') showBoard(focus); else showReport(focus);
}

async function advanceToBoard() {
  if (busy || phase !== 'report') return;
  setBusy(true); feedback();
  try {
    access = await updatedStatus(await api('advance', 'POST', {step: 'report'}));
    if (access.complete) enter();
    else if (access.introStage === 'board') showBoard();
    else throw new Error('Your place in the introduction could not be saved. Select Continue to try again.');
  } catch (error) {
    if (error.status === 401) {
      await loadAccess();
      feedback('Your session expired. Choose how to continue.');
    } else { feedback(error.message); }
  } finally { setBusy(false); }
}

function showAccess(focus = false) {
  if (setup && access.canConfigure) {
    showAccount(focus);
    get('google-setup').open = true;
    return;
  }
  if (access.complete && (access.role === 'member' || (access.role === 'guest' && !upgrade))) { enter(); return; }
  if (access.role === 'member' || (access.role === 'guest' && !upgrade)) resumeIntroduction(focus);
  else showAccount(focus);
}

async function loadAccess() {
  get('retry-access').hidden = true;
  get('loading-note').textContent = 'Checking your access…';
  showPanel('loading', false);
  try { access = await api('status'); showAccess(false); }
  catch {
    get('loading-note').textContent = 'Spotfix could not check your access. Check your connection and try again.';
    get('retry-access').hidden = false;
  }
}

get('retry-access').onclick = loadAccess;
get('retry-google').onclick = startGoogle;
get('resume-member').onclick = () => access.complete ? enter() : resumeIntroduction();
get('preview-tour').onclick = () => {
  if (phase !== 'board' || busy || document.querySelector('dialog[open]')) return;
  startTour({
    renderTourStep(key, stage) {
      if (!stage.firstElementChild) stage.append(get('sample-board').content.cloneNode(true));
      return stage.querySelector('[data-preview="' + key + '"]');
    }
  });
};
get('back-to-account').onclick = () => showAccount(true);
get('to-board').onclick = advanceToBoard;
get('back-to-report').onclick = () => showReport();
get('profile-fields').addEventListener('input', () => { nameEdited = true; });

get('choose-guest').onclick = async () => {
  if (busy) return;
  if (access.role === 'guest') { if (access.complete) enter(); else resumeIntroduction(); return; }
  setBusy(true); feedback();
  try {
    access = await updatedStatus(await api('guest', 'POST'));
    if (access.role !== 'guest') throw new Error('Guest access could not be started. Please try again.');
    if (access.complete) enter(); else resumeIntroduction();
  } catch (error) { feedback(error.message); }
  finally { setBusy(false); }
};

get('change-account').onclick = async () => {
  if (busy) return;
  setBusy(true); feedback();
  try {
    await api('signout', 'POST');
    access = await api('status');
    nameEdited = false;
    showAccount(true);
  } catch (error) { feedback(error.message); }
  finally { setBusy(false); }
};

get('copy-origin').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.origin);
    feedback('Site origin copied.');
  } catch { feedback('Select and copy the site origin shown above.'); }
};
get('config-form').onsubmit = async event => {
  event.preventDefault();
  if (busy || !access.canConfigure) return;
  const clientId = get('client-id').value.trim();
  if (!/^\d+(?:-[A-Za-z0-9_-]+)?\.apps\.googleusercontent\.com$/.test(clientId)) {
    feedback('Enter the public Web client ID from Google Auth Platform.');
    get('client-id').focus(); return;
  }
  setBusy(true); feedback();
  try {
    await api('config', 'PUT', {clientId});
    access = await api('status');
    get('google-setup').open = false;
    showAccount(true);
    feedback('Google sign-in settings saved.');
  } catch (error) { feedback(error.message); }
  finally { setBusy(false); }
};

get('finish-form').onsubmit = async event => {
  event.preventDefault();
  if (busy || phase !== 'board') return;
  const member = access.role === 'member';
  const name = get('display-name').value.trim();
  if (member && !name) { feedback('Choose a forum display name.'); get('display-name').focus(); return; }
  setBusy(true); feedback('Finishing your introduction…');
  let leaving = false;
  try {
    access = await updatedStatus(await api('complete', 'POST', member ? {name, area: get('neighborhood').value.trim()} : {}));
    if (!access.complete) throw new Error('Your introduction could not be saved. Please try again.');
    enter();
    leaving = true;
  } catch (error) {
    if (error.status === 401) {
      await loadAccess();
      feedback('Your session expired. Choose how to continue.');
    } else { feedback(error.message); }
  }
  finally { if (!leaving) setBusy(false); }
};
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
void loadAccess();
