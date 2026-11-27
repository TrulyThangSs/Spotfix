const width = 720;
const height = 1280;
const seconds = 5;

function integerBytes(value) {
  const bytes = [];
  do {
    bytes.unshift(value % 256);
    value = Math.floor(value / 256);
  } while (value);
  return Uint8Array.from(bytes);
}

// EBML reserves all-one size values. Give those sizes an extra leading byte.
function element(id, parts) {
  const body = new Blob(parts);
  let length = 1;
  while (body.size >= 2 ** (7 * length) - 1) length++;
  const size = new Uint8Array(length);
  let value = body.size;
  for (let i = length - 1; i >= 0; i--) {
    size[i] = value % 256;
    value = Math.floor(value / 256);
  }
  size[0] |= 1 << (8 - length);
  return new Blob([integerBytes(id), size, body]);
}

const numberElement = (id, value) => element(id, [integerBytes(value)]);

// A lossy WebP contains a complete VP8 keyframe. Five timestamped copies create a
// seekable-duration, silent WebM without a camera, a remote encoder or a realtime wait.
export function webmFromWebP(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = pos => String.fromCharCode(...bytes.subarray(pos, pos + 4));
  if (bytes.length < 20 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return null;
  let frame;
  for (let pos = 12; pos + 8 <= bytes.length;) {
    const size = view.getUint32(pos + 4, true);
    if (pos + 8 + size > bytes.length) return null;
    if (tag(pos) === 'VP8 ') { frame = bytes.subarray(pos + 8, pos + 8 + size); break; }
    pos += 8 + size + (size % 2);
  }
  if (!frame || frame.length < 10 || frame[3] !== 0x9d || frame[4] !== 0x01 || frame[5] !== 0x2a) return null;
  const w = (frame[6] + 256 * frame[7]) & 0x3fff;
  const h = (frame[8] + 256 * frame[9]) & 0x3fff;
  const duration = new DataView(new ArrayBuffer(8));
  duration.setFloat64(0, seconds * 1000);
  const header = element(0x1a45dfa3, [
    numberElement(0x4286, 1), numberElement(0x42f7, 1),
    numberElement(0x42f2, 4), numberElement(0x42f3, 8),
    element(0x4282, ['webm']), numberElement(0x4287, 2), numberElement(0x4285, 2)
  ]);
  const info = element(0x1549a966, [
    numberElement(0x2ad7b1, 1_000_000), element(0x4489, [duration.buffer]),
    element(0x4d80, ['Spotfix']), element(0x5741, ['Spotfix'])
  ]);
  const track = element(0x1654ae6b, [element(0xae, [
    numberElement(0xd7, 1), numberElement(0x73c5, 1), numberElement(0x83, 1),
    numberElement(0x9c, 0), element(0x86, ['V_VP8']), numberElement(0x23e383, 1_000_000_000),
    element(0xe0, [numberElement(0xb0, w), numberElement(0xba, h)])
  ])]);
  const blocks = [];
  for (let second = 0; second < seconds; second++) {
    const timestamp = second * 1000;
    blocks.push(element(0xa3, [Uint8Array.of(0x81, timestamp >> 8, timestamp & 255, 0x80), frame]));
  }
  const cluster = element(0x1f43b675, [numberElement(0xe7, 0), ...blocks]);
  return new Blob([header, element(0x18538067, [info, track, cluster])], {type: 'video/webm'});
}

async function withImage(blob, draw) {
  const src = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('This photo could not be opened. Try reloading the post.'));
      image.src = src;
    });
    return await draw(image);
  } finally { URL.revokeObjectURL(src); }
}

function encode(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('The browser could not export this image.')),
    type, quality
  ));
}

export async function asJPEG(blob) {
  if (blob.type === 'image/jpeg') return blob;
  return withImage(blob, image => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d', {alpha: false});
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);
    return encode(canvas, 'image/jpeg', .9);
  });
}

async function recordStill(still, signal) {
  if (!window.MediaRecorder || !still.captureStream) {
    throw new Error('This browser cannot make a video from the photo. Download the JPEG and export a video in your device’s photo editor.');
  }
  const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'];
  const type = types.find(t => MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('This browser cannot encode an MP4 or WebM clip.');
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = still.width;
  canvas.height = still.height;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(8);
  try {
    const recorder = new MediaRecorder(stream, {mimeType: type, videoBitsPerSecond: 1_200_000});
    return await new Promise((resolve, reject) => {
      const chunks = [];
      const paint = () => ctx.drawImage(still, 0, 0);
      const interval = setInterval(paint, 120);
      const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
      const stopTimer = setTimeout(stop, seconds * 1000);
      const deadline = setTimeout(() => finish(new Error('Video export took too long. Please try again with this tab open.')), 9500);
      const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
      function finish(error) {
        clearInterval(interval);
        clearTimeout(stopTimer);
        clearTimeout(deadline);
        signal.removeEventListener('abort', abort);
        recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
        stop();
        if (error) reject(error);
        else resolve(new Blob(chunks, {type: type.split(';')[0]}));
      }
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => finish(new Error('The video encoder stopped. Try exporting again.'));
      recorder.onstop = () => finish(chunks.length ? null : new Error('The browser returned an empty clip.'));
      signal.addEventListener('abort', abort, {once: true});
      try {
        recorder.start();
        paint();
      } catch (error) { finish(error); }
    });
  } finally { stream.getTracks().forEach(t => t.stop()); }
}

export async function createPhotoClip(blob, signal) {
  signal.throwIfAborted();
  const canvas = await withImage(blob, image => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d', {alpha: false});
    ctx.fillStyle = '#28262d';
    ctx.fillRect(0, 0, width, height);
    function draw(scale) {
      const w = image.naturalWidth * scale;
      const h = image.naturalHeight * scale;
      ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
    }
    ctx.save();
    ctx.filter = 'blur(28px)';
    draw(1.15 * Math.max(width / image.naturalWidth, height / image.naturalHeight));
    ctx.restore();
    ctx.fillStyle = 'rgba(24,21,29,.65)';
    ctx.fillRect(0, 0, width, height);
    draw(Math.min(width / image.naturalWidth, height / image.naturalHeight));
    return c;
  });
  signal.throwIfAborted();
  let encoded;
  try {
    const frame = await encode(canvas, 'image/webp', .84);
    encoded = webmFromWebP(new Uint8Array(await frame.arrayBuffer()));
  } catch { /* Some browsers record video without providing a WebP canvas encoder. */ }
  signal.throwIfAborted();
  return encoded || recordStill(canvas, signal);
}
