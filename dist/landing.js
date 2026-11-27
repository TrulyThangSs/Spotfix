import {icon, fillIcons} from './icons.js';
import {mountFieldGuide} from './field/guide.js';
import {esc, setupInfoDialog} from './ui.js';
import {signOutSession} from './entry/session-actions.js';

const $ = id => document.getElementById(id);
const dialog = setupInfoDialog();
fillIcons();
const menu = $('mobile-menu');
const menuButton = $('nav-toggle');
function setMenu(open) {
  menu.hidden = !open;
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}
menuButton.onclick = () => setMenu(menu.hidden);
menu.addEventListener('click', () => setMenu(false));
document.addEventListener('click', event => {
  if (!menu.hidden && !event.target.closest('#mobile-menu, #nav-toggle')) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !menu.hidden) {
    setMenu(false);
    menuButton.focus();
  }
});

document.querySelector('[data-dialog="privacy"]').onclick = () => {
  dialog('Your report and your data', '<p>Your photo is resized and analyzed in this browser. Real drafts, including the photo and location, are saved on this device. Delete them under My drafts.</p><p>GPS is optional. Looking up an address sends coordinates or search text to Photon. The online map requests tiles for the area on screen. The downtown Jacksonville field map is bundled with the app.</p><p>You choose when to hand the ticket to your mail app or city form. Posting to the Neighborhood board is a separate action. Forum members with access can see the display name, photo, caption, and neighborhood you choose to share.</p>');
};
let photoCredits;
document.querySelector('[data-dialog="credits"]').onclick = async () => {
  try {
    if (!photoCredits) {
      const response = await fetch('/assets/photos/credits.json');
      if (!response.ok) throw new Error('Photo credits unavailable');
      photoCredits = await response.json();
    }
    const list = photoCredits.map(photo =>
      '<li><a href="' + esc(photo.source) + '" target="_blank" rel="noopener">' + esc(photo.title) +
      '</a> by ' + esc(photo.author) + '. <a href="' + esc(photo.licenseUrl) + '" target="_blank" rel="noopener">' +
      esc(photo.license) + '</a>.</li>').join('');
    dialog('Project credits',
      '<p>OpenAI Codex helped design and implement this project. TinyCLIP and Microsoft ONNX Runtime power the on-device classifier. The app drafts tickets from editable templates and model-selected observations.</p>' +
      '<p>These field photographs were cropped, resized, and encoded as WebP under their original licenses.</p><ul>' + list + '</ul>' +
      '<p>OpenAI ImageGen created the street scene used on the forum welcome screen. The map uses Leaflet, U.S. Census Bureau data, and OpenStreetMap contributors.</p>');
  } catch {
    dialog('Project credits', '<p><a href="/assets/photos/credits.json">Photograph credits</a></p>');
  }
};

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const motionButton = $('motion-toggle');
let paused = reduced.matches;
try { paused ||= localStorage.getItem('snap-send-motion') === 'paused'; } catch {}
function motion() {
  motionButton.innerHTML = icon(paused ? 'play' : 'pause') + '<span>' + (paused ? 'Play motion' : 'Pause motion') + '</span>';
  motionButton.setAttribute('aria-pressed', String(paused));
  motionButton.setAttribute('aria-label', paused ? 'Play cover animations' : 'Pause cover animations');
  document.documentElement.dataset.motion = paused ? 'paused' : 'playing';
  document.dispatchEvent(new CustomEvent('ribbon:pause', {detail: paused}));
}
motionButton.onclick = () => {
  paused = !paused;
  try { localStorage.setItem('snap-send-motion', paused ? 'paused' : 'playing'); } catch {}
  motion();
};
reduced.addEventListener('change', event => { paused = event.matches; motion(); });
motion();
const guide = mountFieldGuide($('field-stage'));
window.addEventListener('pagehide', guide.suspend);

function visitCoverSection() {
  const section = location.hash.slice(1);
  if (document.documentElement.hasAttribute('data-opening-app') || guide.route(section)) return;
  if (section === 'how-it-works' || section === 'issue-guide') {
    requestAnimationFrame(() => $(section).scrollIntoView({behavior: reduced.matches ? 'instant' : 'smooth'}));
  } else if (!section || section === 'home') {
    window.scrollTo({top: 0, behavior: 'instant'});
  }
}

window.addEventListener('hashchange', visitCoverSection);
if (!document.documentElement.hasAttribute('data-opening-app')) {
  visitCoverSection();
  import('./art/ribbon.js').then(motion).catch(() => {});
}

// Account controls enhance an already usable cover. Visiting it never starts a session.
const exitButtons = [...document.querySelectorAll('[data-session-signout]')];
let statusRead = 0;
async function updateAccountControls() {
  const revision = ++statusRead;
  for (const button of exitButtons) button.hidden = true;
  try {
    const response = await fetch('/api/access/status', {credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json'}});
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) return;
    const {role} = await response.json();
    if (revision !== statusRead || (role !== 'guest' && role !== 'member')) return;
    for (const button of exitButtons) {
      button.textContent = role === 'guest' ? 'Exit guest mode' : 'Sign out';
      button.hidden = false;
    }
  } catch { /* The cover also works on static hosts and when the account service is offline. */ }
}
for (const button of exitButtons) {
  button.onclick = async () => {
    for (const control of exitButtons) control.disabled = true;
    try {
      await signOutSession();
      await updateAccountControls();
    } catch {
      dialog('Sign out', '<p>Your request could not be confirmed. Try signing out again.</p>');
    } finally {
      for (const control of exitButtons) control.disabled = false;
    }
  };
}
window.addEventListener('pageshow', updateAccountControls);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void updateAccountControls(); });
