import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';

const contentTypes = {
  '.css': 'text/css', '.geojson': 'application/geo+json', '.html': 'text/html', '.js': 'text/javascript',
  '.json': 'application/json', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.md': 'text/plain', '.mjs': 'text/javascript',
  '.mp4': 'video/mp4', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.wasm': 'application/wasm',
  '.webm': 'video/webm', '.webp': 'image/webp', '.woff2': 'font/woff2'
};
const reserved = new Set(['server', 'client', '_appgen_meta', 'drizzle']);

export function localAssets(directory) {
  return { async fetch(request) {
    const method = request.method;
    if (!['GET', 'HEAD'].includes(method)) return new Response(null, {status: 405, headers: {Allow: 'GET, HEAD'}});
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url).pathname); }
    catch { return new Response(null, {status: 400}); }
    const segments = pathname.split('/').filter(Boolean);
    if (pathname.includes('\\') || pathname.includes('\0') || reserved.has(segments[0]) || segments.some(s => s.startsWith('.'))) {
      return new Response(null, {status: 404});
    }
    let filename = join(directory, ...segments);
    try {
      let info = await stat(filename);
      if (info.isDirectory()) { filename = join(filename, 'index.html'); info = await stat(filename); }
      if (!info.isFile()) return new Response(null, {status: 404});
      const headers = new Headers({'Content-Type': contentTypes[extname(filename)] ?? 'application/octet-stream',
        'Accept-Ranges': 'bytes', 'Content-Length': String(info.size), 'Cache-Control': 'no-cache'});
      const range = request.headers.get('Range');
      let chunk, status = 200;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        const start = match?.[1] ? Number(match[1]) : Math.max(0, info.size - Number(match?.[2]));
        const end = match?.[2] && match[1] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
        if (!match || !match[1] && !match[2] || start > end || start >= info.size) {
          return new Response(null, {status: 416, headers: {'Content-Range': 'bytes */' + info.size}});
        }
        chunk = {start, end}; status = 206;
        headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + info.size);
        headers.set('Content-Length', String(end - start + 1));
      }
      const body = method === 'HEAD' ? null : Readable.toWeb(createReadStream(filename, chunk));
      return new Response(body, {status, headers});
    } catch (error) {
      if (['ENOENT','ENOTDIR'].includes(error.code)) return new Response(null, {status: 404});
      throw error;
    }
  }};
}
