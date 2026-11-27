import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { route } from '../server/index.js';
import { localAssets } from './local-assets.mjs';
import { readDocument } from './documents.mjs';
import { localStorage } from './local-storage.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
function argument(name, fallback) {
  const combined = args.find(arg => arg.startsWith(name + '='));
  if (combined) return combined.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}
const host = argument('--host', '127.0.0.1');
const port = Number(argument('--port', process.env.PORT || '5173'));
const { DB, BUCKET } = await localStorage(path.join(root, '.local-forum'), path.join(root, 'drizzle'));
const env = {...process.env, DB, BUCKET, ASSETS: localAssets(path.join(root, 'dist'))};

const server = createServer(async (input, output) => {
  try {
    const url = new URL(input.url, 'http://' + input.headers.host);
    const headers = new Headers();
    for (const [name,value] of Object.entries(input.headers)) {
      if (value !== undefined && !name.startsWith('oai-authenticated-user-')) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    const options = {method: input.method, headers};
    if (!['GET', 'HEAD'].includes(input.method)) { options.body = Readable.toWeb(input); options.duplex = 'half'; }
    const request = new Request(url, options);
    // The local server never manufactures a Google member or a hosting-owner identity.
    const result = await route(request, env, null, readDocument);
    output.statusCode = result.status;
    for (const [name,value] of result.headers) {
      if (name !== 'set-cookie') output.setHeader(name, value);
    }
    const cookies = result.headers.getSetCookie();
    if (cookies.length) output.setHeader('Set-Cookie', cookies);
    if (result.body) await pipeline(Readable.fromWeb(result.body), output);
    else output.end();
  } catch (error) {
    if (output.destroyed || error.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    if (!output.headersSent) output.writeHead(500, {'Content-Type':'text/plain'});
    output.end('The preview could not complete this request.');
    console.error('Development request failed:', error.message);
  }
});
server.listen(port, host, () => console.log('Spotfix preview: http://' + host + ':' + port));
