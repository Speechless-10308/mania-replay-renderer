export class ReplayClock {
  constructor(audio, onAudioFailure) {
    this.audio = audio;
    this.onAudioFailure = onAudioFailure;
    this.playing = false;
    this.mediaPlaying = false;
    this.rate = 1;
    this.mediaRateAccepted = true;
    this.preservesPitch = true;
    this.position = 0;
    this.begin = 0;
    this.end = 0;
    this.epoch = 0;
    this.generation = 0;
    audio.addEventListener("ended", () => {
      if (!this.mediaPlaying) return;
      this.position = audio.currentTime * 1000;
      this.epoch = performance.now();
      this.mediaPlaying = false;
      this.usableAudio = false;
    });
  }

  load(url, begin, end, rate, preservesPitch = true) {
    this.pause();
    this.audio.removeAttribute("src");
    if (url) this.audio.src = url;
    this.audio.load();
    this.url = url;
    this.usableAudio = Boolean(url);
    this.begin = begin;
    this.end = end;
    this.seek(begin);
    this.setRate(rate, preservesPitch);
  }

  switchToAudio() {
    const token = ++this.generation;
    this.mediaPlaying = true;
    this.audio.currentTime = Math.max(0, this.position / 1000);
    this.audio.play().catch(() => {
      if (token !== this.generation) return;
      this.mediaPlaying = false;
      this.usableAudio = false;
      this.epoch = performance.now();
      this.onAudioFailure();
    });
  }

  time() {
    if (!this.playing) return this.position;
    if (this.mediaPlaying) return this.audio.currentTime * 1000;
    const time = this.position + (performance.now() - this.epoch) * this.rate;
    if (
      this.usableAudio &&
      this.mediaRateAccepted &&
      time >= 0 &&
      (!Number.isFinite(this.audio.duration) ||
        time < this.audio.duration * 1000)
    ) {
      this.position = time;
      this.switchToAudio();
    }
    return time;
  }

  play() {
    if (this.playing) return;
    if (this.position >= this.end) this.seek(this.begin);
    this.playing = true;
    this.epoch = performance.now();
    if (this.url && !this.audio.error) this.usableAudio = true;
    this.time();
  }

  pause() {
    if (this.playing) {
      this.position = this.mediaPlaying
        ? this.audio.currentTime * 1000
        : this.position + (performance.now() - this.epoch) * this.rate;
    }
    this.playing = false;
    this.mediaPlaying = false;
    this.generation++;
    this.audio.pause();
  }

  finish() {
    this.playing = false;
    this.mediaPlaying = false;
    this.position = this.end;
    this.generation++;
  }

  seek(value) {
    const playing = this.playing;
    this.pause();
    this.position = Math.min(this.end, Math.max(this.begin, value));
    if (playing && this.position < this.end) this.play();
  }

  setRate(rate, preservesPitch = this.preservesPitch) {
    const position = this.time();
    try {
      this.audio.playbackRate = rate;
      this.mediaRateAccepted = Math.abs(this.audio.playbackRate - rate) < 1e-6;
    } catch {
      this.mediaRateAccepted = false;
    }
    if (!this.mediaRateAccepted && this.mediaPlaying) {
      this.mediaPlaying = false;
      this.generation++;
      this.audio.pause();
    }
    this.audio.preservesPitch = preservesPitch;
    this.preservesPitch = preservesPitch;
    this.rate = rate;
    this.position = position;
    this.epoch = performance.now();
  }
}
