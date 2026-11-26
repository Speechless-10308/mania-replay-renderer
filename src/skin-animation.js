const cacheSize = 8;

export class SkinAnimation {
  constructor(frames, { frameRate = 60, releaseTexture } = {}) {
    this.frames = frames;
    this.frameRate = frameRate;
    this.releaseTexture = releaseTexture;
    this.cache = new Map();
    this.displayed = null;
  }

  index(time) {
    return (
      Math.floor((Math.max(0, time) * this.frameRate) / 1000) %
      this.frames.length
    );
  }

  release(sprite) {
    if (!sprite?.image) return;
    this.releaseTexture?.(sprite.image);
    sprite.image.close?.();
  }

  prepare(time, prefetch = false) {
    if (!this.frames.length) return null;
    const index = this.index(time);
    const count = Math.min(this.frames.length, prefetch ? 4 : 1);
    for (let offset = 0; offset < count; offset++) {
      const id = (index + offset) % this.frames.length;
      if (this.cache.has(id)) continue;
      const entry = { sprite: null };
      this.cache.set(id, entry);
      entry.pending = this.frames[id]().then((sprite) => {
        if (this.cache.get(id) !== entry) {
          this.release(sprite);
          return null;
        }
        entry.sprite = sprite;
        entry.pending = null;
        return sprite;
      });
    }
    for (const [id, entry] of this.cache) {
      if (this.cache.size <= cacheSize) break;
      if (
        id === this.displayed ||
        (id - index + this.frames.length) % this.frames.length < count
      )
        continue;
      this.cache.delete(id);
      this.release(entry.sprite);
    }
    return this.cache.get(index).pending;
  }

  frame(time) {
    if (!this.frames.length) return null;
    const index = this.index(time);
    if (this.cache.get(index)?.sprite) this.displayed = index;
    return this.cache.get(this.displayed)?.sprite || null;
  }

  dispose() {
    for (const { sprite } of this.cache.values()) this.release(sprite);
    this.cache.clear();
    this.displayed = null;
  }
}
