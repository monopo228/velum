// Supertonic 3 inference. Follows the pipeline of the MIT-licensed web sample
// (github.com/supertone-inc/supertonic, web/helper.js): duration predictor ->
// text encoder -> flow-matching denoiser -> vocoder.
import {normalize} from './normalize.js';

export class Supertonic {
  // read(path) -> Response with a model file.
  static async create({ort, read, provider}) {
    const engine = new Supertonic();
    engine.ort = ort;
    engine.read = read;
    engine.voices = new Map();
    engine.config = await (await read('onnx/tts.json')).json();
    engine.indexer = await (await read('onnx/unicode_indexer.json')).json();
    engine.sampleRate = engine.config.ae.sample_rate;
    const open = async name => ort.InferenceSession.create(
        new Uint8Array(await (await read(`onnx/${name}.onnx`)).arrayBuffer()),
        {executionProviders: [provider], graphOptimizationLevel: 'all', logSeverityLevel: 3});
    // One at a time: the peak is one file, not the whole model twice.
    engine.duration = await open('duration_predictor');
    engine.encoder = await open('text_encoder');
    engine.denoiser = await open('vector_estimator');
    engine.vocoder = await open('vocoder');
    return engine;
  }

  async voice(name) {
    if (!this.voices.has(name)) {
      const json = await (await this.read(`voice_styles/${name}.json`)).json();
      const tensor = part => new this.ort.Tensor('float32',
          Float32Array.from(part.data.flat(Infinity)), part.dims);
      this.voices.set(name, {ttl: tensor(json.style_ttl), dp: tensor(json.style_dp)});
    }
    return this.voices.get(name);
  }

  async synthesize(text, {lang, voice = 'F1', steps = 8, speed = 1}) {
    const {Tensor} = this.ort;
    const style = await this.voice(voice);
    const ids = Array.from(normalize(text, lang),
        char => this.indexer[char.codePointAt(0)] ?? -1).filter(id => id >= 0);
    if (!ids.length) return new Float32Array();
    const text_ids = new Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
    const text_mask = new Tensor('float32', new Float32Array(ids.length).fill(1), [1, 1, ids.length]);

    const {duration} = await this.duration.run({text_ids, style_dp: style.dp, text_mask});
    const seconds = duration.data[0] / speed;
    const {text_emb} = await this.encoder.run({text_ids, style_ttl: style.ttl, text_mask});

    const samples = Math.floor(seconds * this.sampleRate);
    const chunk = this.config.ae.base_chunk_size * this.config.ttl.chunk_compress_factor;
    const length = Math.max(1, Math.ceil(samples / chunk));
    const depth = this.config.ttl.latent_dim * this.config.ttl.chunk_compress_factor;
    let latent = new Tensor('float32', gaussian(depth * length), [1, depth, length]);
    const latent_mask = new Tensor('float32', new Float32Array(length).fill(1), [1, 1, length]);
    const total_step = new Tensor('float32', [steps], [1]);
    for (let step = 0; step < steps; step++) {
      const {denoised_latent} = await this.denoiser.run({
        noisy_latent: latent, text_emb, style_ttl: style.ttl, latent_mask, text_mask,
        current_step: new Tensor('float32', [step], [1]), total_step});
      latent = denoised_latent;
    }
    const {wav_tts} = await this.vocoder.run({latent});
    return wav_tts.data.slice(0, samples);
  }

  async release() {
    for (const session of [this.duration, this.encoder, this.denoiser, this.vocoder]) {
      await session.release();
    }
  }
}

function gaussian(count) {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) *
        Math.cos(2 * Math.PI * Math.random());
  }
  return out;
}
