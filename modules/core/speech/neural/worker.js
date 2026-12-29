// Dedicated worker: owns the model, so terminating it frees all of the memory.
import * as ort from '../vendor/onnxruntime-web/ort.jspi.bundle.min.mjs';
import {read} from './store.js';
import {Supertonic} from './supertonic.js';

ort.env.wasm.wasmPaths = {
  wasm: new URL('../vendor/onnxruntime-web/ort-wasm-simd-threaded.jspi.wasm', import.meta.url).href};
ort.env.wasm.numThreads = self.crossOriginIsolated ?
    Math.min(4, Math.max(1, navigator.hardwareConcurrency >> 1)) : 1;
ort.env.logLevel = 'error';

let engine;
let provider;

async function load(preferred) {
  const gpu = preferred !== 'wasm' && await navigator.gpu?.requestAdapter().catch(() => null);
  provider = gpu ? 'webgpu' : 'wasm';
  try {
    return await Supertonic.create({ort, read, provider});
  } catch (error) {
    if (provider === 'wasm') throw error;
    provider = 'wasm';  // A broken GPU driver must not cost the user the voice.
    return Supertonic.create({ort, read, provider});
  }
}

let tail = Promise.resolve();
const cancelled = new Set();

onmessage = ({data}) => {
  if (data.cancel) {
    cancelled.add(data.cancel);
    return;
  }
  tail = tail.then(async () => {
    const {id, text, lang, voice, steps, preferred} = data;
    if (cancelled.delete(id)) return postMessage({id, error: 'cancelled'});
    try {
      const started = performance.now();
      engine ??= load(preferred);
      const model = await engine;
      const ready = performance.now();
      const samples = await model.synthesize(text, {lang, voice, steps: steps ?? (provider === 'wasm' ? 5 : 8)});
      postMessage({id, samples, sampleRate: model.sampleRate, provider,
        loadMs: ready - started, synthMs: performance.now() - ready}, [samples.buffer]);
    } catch (error) {
      engine = undefined;
      postMessage({id, error: String(error?.message ?? error)});
    }
  });
};
