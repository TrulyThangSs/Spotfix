/* TinyCLIP runs on the resident's device. All model and runtime assets are same-origin. */
'use strict';

const asset = name => new URL(name, self.location.href).href;
const side = 224;
const plane = side * side;
const mean = [0.48145466, 0.4578275, 0.40821073];
const std = [0.26862954, 0.26130258, 0.27577711];
let loading;
let pending;
let running = false;

async function loadModel() {
  if (!loading) {
    loading = (async () => {
      importScripts(asset('ort.wasm.min.js'));
      const ort = self.ort;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = {
        mjs: asset('ort-wasm-simd-threaded.mjs'),
        wasm: asset('ort-wasm-simd-threaded.wasm')
      };
      const [modelResponse, promptsResponse] = await Promise.all([
        fetch(asset('tinyclip-image.onnx')), fetch(asset('prompts.json'))
      ]);
      if (!modelResponse.ok || !promptsResponse.ok) throw new Error('Unable to load vision model');
      const [bytes, prompts] = await Promise.all([modelResponse.arrayBuffer(), promptsResponse.json()]);
      const session = await ort.InferenceSession.create(new Uint8Array(bytes), {
        executionProviders: ['wasm'], graphOptimizationLevel: 'all'
      });
      return { ort, session, prompts };
    })().catch(error => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}

function normalize(pixels) {
  const { width, height, data } = pixels;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || data?.length !== width * height * 4) {
    throw new Error('Invalid RGBA pixels');
  }
  const input = new Float32Array(plane * 3);
  const crop = Math.min(width, height);
  const step = crop / side;
  const left = (width - crop) / 2;
  const top = (height - crop) / 2;
  for (let y = 0; y < side; y++) {
    const sourceY = Math.floor(top + (y + 0.5) * step);
    for (let x = 0; x < side; x++) {
      const pixel = y * side + x;
      const offset = (sourceY * width + Math.floor(left + (x + 0.5) * step)) * 4;
      for (let channel = 0; channel < 3; channel++) {
        input[channel * plane + pixel] = (data[offset + channel] / 255 - mean[channel]) / std[channel];
      }
    }
  }
  return input;
}

async function imagePixels(image) {
  if (!(image instanceof Blob)) throw new Error('Missing image');
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
    const error = new Error('This browser requires a resized image.');
    error.code = 'pixels-required';
    throw error;
  }
  const bitmap = await createImageBitmap(image);
  try {
    const crop = Math.min(bitmap.width, bitmap.height);
    const context = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, side, side);
    return context.getImageData(0, 0, side, side);
  } finally {
    bitmap.close();
  }
}

function similarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

function suggest(embedding, prompts) {
  const ranked = Object.entries(prompts.categories).map(([category, vectors]) => ({
    category, value: Math.max(...vectors.map(vector => similarity(embedding, vector)))
  })).sort((a, b) => b.value - a.value);
  const best = ranked[0];
  const margin = best.value - ranked[1].value;
  // The learned TinyCLIP logit scale is 50.00432. This is relative to our prompt set.
  const score = 1 / ranked.reduce((sum, item) => sum + Math.exp((item.value - best.value) * 50.00432), 0);
  const category = best.value < 0.27 ? 'other' : best.category;
  const needsReview = category === 'other' || margin < 0.018 || score < 0.63;
  let observation = '';
  if (!needsReview && prompts.observations[category]) {
    const cues = prompts.observations[category].map(cue => ({
      text: cue.text, value: similarity(embedding, cue.vector)
    })).sort((a, b) => b.value - a.value);
    if (cues[0].value >= 0.34 && cues[0].value - cues[1].value >= 0.022) observation = cues[0].text;
  }
  return { category, score, needsReview, observation };
}

async function classify({ id, image, pixels }) {
  self.postMessage({ id, type: 'status', stage: 'loading' });
  const [model, rgba] = await Promise.all([loadModel(), pixels || imagePixels(image)]);
  self.postMessage({ id, type: 'status', stage: 'analyzing' });
  const input = new model.ort.Tensor('float32', normalize(rgba), [1, 3, side, side]);
  let output;
  try {
    output = (await model.session.run({ pixel_values: input })).image_embeds;
    self.postMessage({ id, type: 'result', ...suggest(output.data, model.prompts) });
  } finally {
    input.dispose();
    output?.dispose();
  }
}

async function drainQueue() {
  running = true;
  while (pending) {
    const request = pending;
    pending = undefined;
    try {
      await classify(request);
    } catch (error) {
      self.postMessage({
        id: request.id, type: 'error', code: error.code || 'vision-unavailable',
        message: error.code === 'pixels-required' ? error.message : 'Photo analysis is unavailable on this device. Choose the issue type to continue.'
      });
    }
  }
  running = false;
}

self.onmessage = ({ data }) => {
  // When a resident replaces a photo, avoid starting stale queued inferences.
  if (pending) self.postMessage({ id: pending.id, type: 'error', code: 'superseded', message: 'Photo replaced.' });
  pending = data;
  if (!running) void drainQueue();
};
