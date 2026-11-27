import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { documentNames, readDocument } from './documents.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const client = path.join(dist, 'client');
const worker = path.join(dist, 'server');
const metadata = path.join(dist, '.openai');
const staticMirror = process.argv.includes('--static');
const hosted = new URL(process.env.SPOTFIX_APP_ORIGIN || 'https://snap-and-send-311.fartarcher.chatgpt.site');
if (hosted.protocol !== 'https:' || hosted.username || hosted.password || hosted.pathname !== '/' || hosted.search || hosted.hash) {
  throw new Error('SPOTFIX_APP_ORIGIN must be an HTTPS origin such as https://spotfix.example.');
}
let hosting = { d1: 'DB', r2: 'BUCKET' };
try {
  hosting = JSON.parse(await readFile(path.join(root, '.openai/hosting.json'), 'utf8'));
} catch (error) {
  // Downloaded portable copies can be built before selecting a Sites project.
  if (error.code !== 'ENOENT') throw error;
}

const assets = (await readdir(dist, {withFileTypes: true})).filter(entry =>
  !entry.name.startsWith('.') && !['server', 'client', '_appgen_meta'].includes(entry.name)
);
for (const directory of [client, worker, metadata]) {
  await rm(directory, {recursive: true, force: true});
  await mkdir(directory, {recursive: true});
}
for (const asset of assets) {
  await cp(path.join(dist, asset.name), path.join(client, asset.name), {recursive: true});
}
// Member and guest documents are Worker modules, never public static assets.
const pages = Object.fromEntries(await Promise.all(documentNames.map(async name => [name, await readDocument(name)])));
for (const entry of await readdir(path.join(root, 'server'), {withFileTypes: true})) {
  if (entry.isFile() && entry.name.endsWith('.js')) {
    const output = entry.name === 'index.js' ? 'router.js' : entry.name;
    await cp(path.join(root, 'server', entry.name), path.join(worker, output));
  }
}
await writeFile(path.join(worker, 'index.js'),
  "import { createWorker } from './router.js';\n" +
  'const documents = ' + JSON.stringify(pages) + ';\n' +
  'export default createWorker(key => documents[key]);\n');
const shell = (await readFile(path.join(root, 'scripts/entry-shell.html'), 'utf8'))
  .replaceAll('{{SPOTFIX_APP_ORIGIN}}', hosted.origin)
  .replace('{{STATIC_MIRROR}}', staticMirror ? 'true' : 'false');
for (const entry of ['reporter/index.html', 'report/index.html', 'drafts/index.html', 'forum/index.html', 'forum/connections/index.html', 'welcome/index.html', 'guest/index.html']) {
  const file = path.join(client, entry);
  await mkdir(path.dirname(file), {recursive: true});
  await writeFile(file, shell);
}
for (const file of ['index.html', 'forum/index.html', 'entry/welcome.js', 'entry/guest.js', 'vision/tinyclip-image.onnx']) {
  if (!(await stat(path.join(client, file))).size) throw new Error('Empty client asset: ' + file);
}
const {default: builtWorker} = await import(new URL('../dist/server/index.js', import.meta.url));
if (typeof builtWorker.fetch !== 'function') throw new Error('Missing Worker fetch handler.');
await writeFile(path.join(metadata, 'hosting.json'), JSON.stringify(hosting, null, 2) + '\n');
await cp(path.join(root, 'drizzle'), path.join(metadata, 'drizzle'), {recursive: true});

// Cloudflare's asset directory is separate from the Worker module graph and SQL metadata.
await writeFile(path.join(worker, 'wrangler.json'), JSON.stringify({
  name: 'spotfix',
  main: 'index.js',
  compatibility_date: '2026-05-15',
  assets: {directory: '../client', binding: 'ASSETS', run_worker_first: true},
  d1_databases: [{binding: hosting.d1, database_name: 'spotfix-community', database_id: '00000000-0000-4000-8000-000000000000'}],
  r2_buckets: [{binding: hosting.r2, bucket_name: 'spotfix-photos'}]
}, null, 2) + '\n');
console.log('Built the Worker, forum, reporter, static assets and database migrations.');
