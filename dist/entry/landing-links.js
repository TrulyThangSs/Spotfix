// Older bookmarks put the reporter or guest samples in the landing page fragment.
// Switch documents before loading the cover. Ordinary cover anchors stay on this page.
(() => {
  function followAppBookmark() {
    const fragment = location.hash;
    let path;
    if (/^#(?:report|drafts|demo)(?:\/|$)/.test(fragment)) path = '/reporter/';
    else if (/^#examples(?:\/|$)/.test(fragment)) path = '/guest/';
    else return;
    document.documentElement.setAttribute('data-opening-app', '');
    location.replace(path + location.search + fragment);
  }
  followAppBookmark();
  window.addEventListener('hashchange', followAppBookmark);
  window.addEventListener('pageshow', () => {
    document.documentElement.removeAttribute('data-opening-app');
    followAppBookmark();
  });
})();
