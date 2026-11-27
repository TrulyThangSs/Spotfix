// A static-first host reaches the Worker through /api/access/open. Restore the
// original URL before the authorized document's modules read its query or hash.
(() => {
  if (location.pathname !== '/api/access/open') return;
  const requested = new URL(location.href).searchParams.get('next') || '/';
  const target = new URL(requested, location.origin);
  if (target.origin === location.origin) history.replaceState(null, '', target.pathname + target.search + target.hash);
})();
