// Protected pages use this shell on static-first hosts. The Worker selects
// the document after checking the session and onboarding.
const destination = location.pathname + location.search + location.hash;
const link = document.getElementById('open-site');
const fallback = new URL(link.href);
const hosted = fallback.origin;
fallback.pathname = location.pathname;
fallback.search = location.search;
fallback.hash = location.hash;
link.href = fallback.href;
async function openSite() {
  if (link.dataset.staticMirror === 'true' && location.origin !== hosted) {
    location.replace(fallback.href);
    return;
  }
  try {
    const response = await fetch('/api/access/status', {headers: {Accept: 'application/json'}, cache: 'no-store', credentials: 'same-origin'});
    if (response.ok && response.headers.get('Content-Type')?.includes('application/json')) {
      const access = await response.json();
      if (['none', 'guest', 'member'].includes(access.role)) {
        location.replace('/api/access/open?next=' + encodeURIComponent(destination));
        return;
      }
    }
  } catch { /* Keep the canonical site link available if this host only serves files. */ }
  document.getElementById('entry-status').textContent = location.origin === hosted
    ? 'The site could not be opened. Try again when your connection is ready.'
    : 'Continue to the hosted Spotfix site for sign-in and guest access.';
}
void openSite();
