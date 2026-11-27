import { t } from "./i18n.js";
import { upperBound } from "./format.js";

export class ReplaySoundPlayer {
  constructor(log) {
    this.log = log;
    this.events = [];
    this.active = new Set();
    this.volume = 0.6;
    this.generation = null;
  }

  enable() {
    if (typeof AudioContext !== "function") return;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.gain = this.context.createGain();
        this.gain.gain.value = this.volume;
        this.gain.connect(this.context.destination);
      }
      if (this.context.state === "suspended") {
        void this.context
          .resume()
          .catch((error) => this.log("warn", t("预览音效"), error));
      }
    } catch (error) {
      this.log("warn", t("预览音效"), error);
    }
  }

  setVolume(value) {
    this.volume = value;
    if (this.gain) this.gain.gain.value = value;
  }

  set(sounds) {
    this.stop();
    this.events = sounds?.events || [];
    this.applause = sounds?.applause;
  }

  stop() {
    this.generation = null;
    for (const source of this.active) {
      source.stop();
      source.disconnect();
    }
    this.active.clear();
  }

  play(buffer, gain, when) {
    const source = this.context.createBufferSource();
    const voice = this.context.createGain();
    source.buffer = buffer;
    voice.gain.value = gain;
    source.connect(voice);
    voice.connect(this.gain);
    source.onended = () => {
      voice.disconnect();
      this.active.delete(source);
    };
    this.active.add(source);
    source.start(when);
  }

  playResult() {
    if (!this.applause) return;
    this.enable();
    if (this.context) this.play(this.applause, 1, this.context.currentTime);
  }

  update(clock, time) {
    if (
      !clock.playing ||
      this.context?.state !== "running" ||
      (clock.mediaPlaying &&
        (clock.audio.seeking ||
          clock.audio.paused ||
          clock.audio.readyState < 3))
    ) {
      if (this.generation !== null) this.stop();
      return;
    }
    if (clock.generation !== this.generation || clock.rate !== this.rate) {
      this.stop();
      this.generation = clock.generation;
      this.rate = clock.rate;
      this.next = upperBound(this.events, time - 0.001, (event) => event.time);
    }
    const horizon = Math.min(clock.end, time + 36 * clock.rate);
    const now = this.context.currentTime;
    while (this.next < this.events.length) {
      const { time: due, buffer, gain } = this.events[this.next];
      if (due > horizon) break;
      this.next++;
      if (due >= time - 75 * clock.rate)
        this.play(
          buffer,
          gain,
          now + Math.max(0, due - time) / (1000 * clock.rate),
        );
    }
  }
}
