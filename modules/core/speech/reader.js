// Playback queue. Knows nothing about Chrome: a backend is any object with
//   speak(segment, {rate, signal}) -> promise resolved when the segment is over
//   prepare(segments), pause(), resume(), setRate(rate) -> bool (applied live)
export class Reader {
  #turn = 0;
  #abort = null;
  #running = false;

  constructor(backend, onChange = () => {}, onError = () => false) {
    this.backend = backend;
    this.onChange = onChange;
    this.onError = onError;  // Returns true when playback should be retried.
    this.items = [];
    this.index = 0;
    this.segment = 0;
    this.status = 'idle';
    this.rate = 1;
  }

  start(items, {index = 0, rate = this.rate} = {}) {
    this.#cancel();
    Object.assign(this, {items, index, segment: 0, rate, status: items.length ? 'playing' : 'idle'});
    this.onChange(this);
    if (items.length) this.#run();
  }

  // Puts back a queue saved before the service worker was stopped.
  restore({items, index, segment, status, rate}) {
    Object.assign(this, {items, index, segment, rate, status});
  }

  pause() {
    if (this.status !== 'playing') return;
    this.status = 'paused';
    this.backend.pause();
    this.onChange(this);
  }

  resume() {
    if (this.status !== 'paused') return;
    this.status = 'playing';
    this.onChange(this);
    if (this.#running) this.backend.resume();
    else this.#run();
  }

  toggle() {
    if (this.status === 'playing') this.pause();
    else this.resume();
  }

  seek(index) {
    if (this.status === 'idle') return;
    this.#cancel();
    this.index = Math.max(0, Math.min(this.items.length - 1, index));
    this.segment = 0;
    this.onChange(this);
    if (this.status === 'playing') this.#run();
  }

  next() {
    if (this.index + 1 >= this.items.length) this.stop();
    else this.seek(this.index + 1);
  }

  previous() { this.seek(this.index - 1); }

  setRate(rate) {
    if (rate === this.rate) return;
    this.rate = rate;
    this.onChange(this);
    if (this.status === 'idle' || this.backend.setRate(rate)) return;
    this.restart();
  }

  // Repeats the current segment, e.g. with another voice.
  restart() {
    this.#cancel();
    if (this.status === 'playing') this.#run();
  }

  stop() {
    this.#cancel();
    Object.assign(this, {items: [], index: 0, segment: 0, status: 'idle'});
    this.onChange(this);
  }

  #cancel() {
    this.#turn++;
    this.#running = false;
    this.#abort?.abort();
    this.#abort = null;
  }

  async #run() {
    const turn = ++this.#turn;
    const {signal} = this.#abort = new AbortController();
    this.#running = true;
    try {
      while (this.index < this.items.length) {
        const {segments} = this.items[this.index];
        while (this.segment < segments.length) {
          const ahead = [...segments.slice(this.segment + 1),
            ...this.items[this.index + 1]?.segments ?? []].slice(0, 2);
          const spoken = this.backend.speak(segments[this.segment], {rate: this.rate, signal});
          this.backend.prepare(ahead);
          await spoken;
          if (turn !== this.#turn) return;
          this.segment++;
        }
        this.segment = 0;
        this.index++;
        if (this.index < this.items.length) this.onChange(this);
      }
      this.stop();
    } catch (error) {
      if (turn !== this.#turn) return;
      this.#cancel();
      // Lost while silent (the engine was unloaded): resume() starts it again.
      if (this.status === 'paused') return;
      if (this.onError(error) && this.status === 'playing') this.#run();
      else this.stop();
    }
  }
}
