/* Shared BGM controller: one <audio> element, WebAudio analyser, tiny emitter.
   Always starts paused — playback only begins after an explicit user gesture. */

const SOURCE = new URL("../../audio/bgm.mp3", import.meta.url).href;
const STORAGE_KEY = "ms.bgm.volume";

const listeners = new Map();

function emit(type, detail) {
  const set = listeners.get(type);
  if (!set) return;
  set.forEach((fn) => {
    try {
      fn(detail);
    } catch (err) {
      console.error("[audio]", err);
    }
  });
}

class AudioController {
  constructor() {
    this.el = new Audio();
    this.el.src = SOURCE;
    this.el.loop = true;
    this.el.preload = "none";
    this.el.crossOrigin = "anonymous";
    this.el.setAttribute("playsinline", "");
    let saved = 0.8;
    try {
      saved = Number(localStorage.getItem(STORAGE_KEY)) || 0.8;
    } catch (err) {
      /* ignore */
    }
    this.el.volume = Math.min(1, Math.max(0, saved));
    this.playing = false;
    this.duration = 0;
    this.time = 0;
    this.ctx = null;
    this.analyser = null;
    this.data = null;
    this._level = 0;
    this._raf = 0;
    this._bind();
  }

  _bind() {
    const el = this.el;
    el.addEventListener("play", () => {
      this.playing = true;
      emit("play");
      this._startLevelLoop();
    });
    el.addEventListener("pause", () => {
      this.playing = false;
      this._stopLevelLoop();
      emit("pause");
    });
    el.addEventListener("loadedmetadata", () => {
      this.duration = Number.isFinite(el.duration) ? el.duration : 0;
      emit("loaded", { duration: this.duration });
    });
    el.addEventListener("timeupdate", () => {
      this.time = el.currentTime;
      emit("time", { time: this.time, duration: this.duration });
    });
    el.addEventListener("ended", () => emit("ended"));
  }

  get started() {
    return this.time > 0 || this.playing;
  }

  get ready() {
    return this.el.readyState >= 1;
  }

  _ensureAnalyser() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      this.ctx = new Ctx();
      const source = this.ctx.createMediaElementSource(this.el);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      source.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.data = new Uint8Array(this.analyser.frequencyBinCount);
    } catch (err) {
      this.analyser = null;
    }
  }

  _startLevelLoop() {
    if (this._raf) return;
    const tick = () => {
      if (!this.playing) {
        this._raf = 0;
        return;
      }
      this._level = this._readLevel();
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _stopLevelLoop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    this._level = 0;
  }

  _readLevel() {
    if (!this.analyser || !this.data) return 0;
    this.analyser.getByteFrequencyData(this.data);
    let sum = 0;
    const bins = Math.min(48, this.data.length);
    for (let i = 0; i < bins; i += 1) sum += this.data[i];
    return sum / bins / 255;
  }

  /** Normalised 0..1 energy of the current frame (for dot-matrix ripples). */
  get level() {
    return this._level;
  }

  /** Frequency bins 0..255, or null before WebAudio is unlocked. */
  get spectrum() {
    return this.data;
  }

  async play() {
    this._ensureAnalyser();
    if (this.ctx && this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch (err) {
        /* ignore */
      }
    }
    try {
      await this.el.play();
    } catch (err) {
      emit("error", err);
    }
  }

  pause() {
    this.el.pause();
  }

  toggle() {
    if (this.playing) {
      this.pause();
      return Promise.resolve(false);
    }
    return this.play().then(() => true);
  }

  seekRatio(ratio) {
    if (!Number.isFinite(this.el.duration)) return;
    const clamped = Math.min(1, Math.max(0, ratio));
    this.el.currentTime = clamped * this.el.duration;
    this.time = this.el.currentTime;
    emit("seek", { ratio: clamped });
  }

  setVolume(value) {
    const volume = Math.min(1, Math.max(0, value));
    this.el.volume = volume;
    try {
      localStorage.setItem(STORAGE_KEY, String(volume));
    } catch (err) {
      /* ignore */
    }
    emit("volume", { volume });
  }

  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type).delete(fn);
  }
}

export const audio = new AudioController();
export default audio;
