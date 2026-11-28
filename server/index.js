import { handleForum } from './forum.js';
import { handleSocial } from './social.js';
import { handleConnectionSettings, socialEnvironment } from './connection-settings.js';
import { handleAccess, readAccess } from './access.js';
import { firebaseGoogleConfig } from './google-id.js';

const noStore = {'Cache-Control': 'private, no-store', 'Vary': 'Cookie', 'X-Content-Type-Options': 'nosniff'};
const pages = new Map([
  ['/', 'home'], ['/index.html', 'home'],
  ['/reporter/', 'reporter'], ['/reporter/index.html', 'reporter'],
  ['/forum/', 'forum'], ['/forum/index.html', 'forum'],
  ['/forum/connections/', 'connections'], ['/forum/connections/index.html', 'connections'],
  ['/welcome/', 'welcome'], ['/welcome/index.html', 'welcome'],
  ['/guest/', 'guest'], ['/guest/index.html', 'guest']
]);
const directories = new Set(['/reporter', '/forum', '/forum/connections', '/welcome', '/guest']);
const coverAndWelcomeAssets = new Set([
  '/entry/boot.js', '/entry/address.js', '/entry/welcome.js', '/entry/entry.css',
  '/entry/landing-links.js', '/entry/session-actions.js', '/landing.js', '/ui.js', '/styles.css',
  '/field/guide.js', '/field/guide.css', '/assets/map/downtown-card.webp',
  '/art/ribbon.js', '/art/ribbon.webp', '/art/print-atlas.webp', '/art/ribbon-loop.mp4', '/art/ribbon-loop.webm',
  '/assets/photos/credits.json', '/assets/photos/dumping.webp', '/assets/photos/drain.webp',
  '/forum/tour.css', '/forum/tour.js', '/icons.js',
  '/assets/mark.svg', '/assets/fonts/instrument-sans.woff2', '/assets/fonts/ibm-plex-mono.woff2',
  '/forum/assets/block-walk.webp', '/assets/photos/pothole.webp', '/assets/photos/streetlight.webp'
]);
const guestAssets = new Set([
  '/entry/guest.css', '/entry/guest.js', '/core.js'
]);

function problem(status, code, error) {
  return Response.json({error, code}, {status, headers: noStore});
}

function memberRequired(access) {
  if (!access) return problem(401, 'sign_in_required', 'Open the welcome screen to continue.');
  if (!access.complete) return problem(403, 'onboarding_required', 'Finish the introduction to enter Spotfix.');
  return problem(403, 'member_required', 'Sign in with Google to use this feature.');
}

function hostedIdentity(request) {
  const hostname = new URL(request.url).hostname;
  if (!hostname.endsWith('.chatgpt.site')) return null;
  // Sites dispatch supplies these headers only after the outer preview gate.
  const id = request.headers.get('oai-authenticated-user-id');
  if (!id) return null;
  return {id, email: request.headers.get('oai-authenticated-user-email')};
}

function redirect(url) {
  return new Response(null, {status: 302, headers: {...noStore, Location: url.toString()}});
}

function bridgeTarget(url) {
  const next = url.searchParams.get('next') || '/';
  if (next.length > 4096 || !next.startsWith('/') || next.startsWith('//') || /[\\\x00-\x1f]/.test(next)) return null;
  const target = new URL(next, url.origin);
  if (target.origin !== url.origin) return null;
  return target;
}

async function documentResponse(key, request, readDocument, useBridge, env) {
  let html = await readDocument(key);
  if (!html) throw new Error('Missing site view.');
  // If a static host served the entry stub first, restore the canonical address
  // before running the page's modules. No private markup is in the static bucket.
  if (useBridge) html = html.replace(/<head>/i, '<head><script src="/entry/address.js"></script>');
  const headers = {...noStore, 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'strict-origin-when-cross-origin'};
  if (key === 'welcome') {
    const firebase = firebaseGoogleConfig(env);
    const scripts = firebase ? ' https://www.gstatic.com/firebasejs/ https://apis.google.com' : '';
    const frame = firebase ? ' https://' + firebase.authDomain : '';
    const connections = firebase ? ' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com' : '';
    headers['Cross-Origin-Opener-Policy'] = 'same-origin-allow-popups';
    headers['Content-Security-Policy'] = [
      "default-src 'self'", "script-src 'self' https://accounts.google.com/gsi/client" + scripts,
      "frame-src https://accounts.google.com/gsi/" + frame, "connect-src 'self' https://accounts.google.com/gsi/" + connections,
      "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
      "img-src 'self' data: https://accounts.google.com", "font-src 'self'", "object-src 'none'",
      "base-uri 'none'", "form-action 'self'"
    ].join('; ');
  }
  return new Response(request.method === 'HEAD' ? null : html, {headers});
}

async function protectedAsset(request, env) {
  const asset = await env.ASSETS.fetch(request);
  const headers = new Headers(asset.headers);
  for (const [name,value] of Object.entries(noStore)) headers.set(name, value);
  return new Response(asset.body, {status: asset.status, statusText: asset.statusText, headers});
}

export async function route(request, env, host, readDocument) {
  const url = new URL(request.url);
  const path = url.pathname;
  const read = request.method === 'GET' || request.method === 'HEAD';
  const notFound = () => problem(404, 'not_found', 'Page not found.');
  try {
    // All shipped asset paths are ASCII. Reject ambiguous spellings before an
    // asset binding or a file-based server can apply its own normalization.
    if (path.includes('%') || path.includes('//') || /(?:^|\/)\./.test(path) ||
        /^\/(?:server|client|views|scripts|drizzle|_appgen_meta)(?:\/|$)/.test(path)) return notFound();
    const bridge = path === '/api/access/open';
    if (!bridge && path.startsWith('/api/access/')) return await handleAccess(request, env, host);

    const target = bridge ? bridgeTarget(url) : url;
    if (!target) return notFound();
    if (read && directories.has(path)) {
      url.pathname += '/';
      return redirect(url);
    }
    if (read && /^\/(?:report|drafts)(?:\/(?:index\.html)?)?$/.test(target.pathname)) {
      if (target.pathname.startsWith('/drafts')) target.hash = 'drafts';
      target.pathname = '/reporter/';
      return redirect(target);
    }

    if (coverAndWelcomeAssets.has(path) && read) return env.ASSETS.fetch(request);
    let page = pages.get(target.pathname);
    if (!page && bridge && directories.has(target.pathname)) page = pages.get(target.pathname + '/');
    if (bridge && !page) return notFound();
    if (page && !read) return problem(405, 'method_not_allowed', 'Open this page with a link.');
    if (page === 'home' || page === 'welcome') return await documentResponse(page, request, readDocument, bridge, env);

    const access = await readAccess(request, env, host);
    const member = access?.complete && access.role === 'member';
    if (page) {
      if (!access?.complete) page = 'welcome';
      else if (access.role === 'guest') page = 'guest';
      else if (page === 'guest') return redirect(new URL('/', url));
      return await documentResponse(page, request, readDocument, bridge, env);
    }

    if (path.startsWith('/api/forum/') || path.startsWith('/api/social/')) {
      if (!member) return memberRequired(access);
      const viewer = access.memberId;
      if (path.startsWith('/api/forum/')) return (await handleForum(request, env, viewer)) || notFound();
      if (path === '/api/social/settings' || path.startsWith('/api/social/settings/')) {
        return await handleConnectionSettings(request, env, viewer);
      }
      return (await handleSocial(request, await socialEnvironment(env, viewer), viewer)) || notFound();
    }
    if (path === '/api' || path.startsWith('/api/') || /\.html?\/?$/i.test(path)) return notFound();
    if (!read) return problem(405, 'method_not_allowed', 'Open this resource with a link.');
    if (!member && !(access?.complete && access.role === 'guest' && guestAssets.has(path))) return memberRequired(access);
    return await protectedAsset(request, env);
  } catch {
    return problem(503, 'unavailable', 'Spotfix could not open this request. Please try again.');
  }
}

export function createWorker(readDocument) {
  return {fetch(request, env) { return route(request, env, hostedIdentity(request), readDocument); }};
}
