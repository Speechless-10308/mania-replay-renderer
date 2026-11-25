const batchSize = 256;
export const textureSlots = 8;
export const floatsPerVertex = 9;

export const quadIndices = new Uint16Array(batchSize * 6);
for (let index = 0; index < batchSize; index++) {
  const vertex = index * 4;
  quadIndices.set(
    [vertex, vertex + 1, vertex + 2, vertex + 2, vertex + 1, vertex + 3],
    index * 6,
  );
}

const whiteTint = [255, 255, 255, 255];

export class SpriteBatch {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.vertices = new Float32Array(batchSize * 4 * floatsPerVertex);
    this.batchTextures = [];
    this.batchSlots = new Map();
    this.quads = 0;
    this.drawCalls = 0;
  }

  draw(
    image,
    x,
    y,
    width,
    height,
    opacity = 1,
    additive = false,
    flip = false,
    transform = {},
  ) {
    if (!image || width <= 0 || height <= 0 || opacity <= 0) return;
    if (
      this.quads &&
      (this.additive !== additive ||
        this.quads === batchSize ||
        (this.batchTextures.length === textureSlots &&
          !this.batchSlots.has(image)))
    ) {
      this.flush();
    }
    this.additive = additive;
    let slot = this.batchSlots.get(image);
    if (slot === undefined) {
      slot = this.batchTextures.length;
      this.batchTextures.push(this.getTexture(image));
      this.batchSlots.set(image, slot);
    }
    const { rotation = 0, flipX = false, tint = whiteTint, region } = transform;
    const alpha = (opacity * tint[3]) / 255;
    const red = (tint[0] * alpha) / 255;
    const green = (tint[1] * alpha) / 255;
    const blue = (tint[2] * alpha) / 255;
    const sine = rotation ? Math.sin(rotation) : 0;
    const cosine = rotation ? Math.cos(rotation) : 1;
    const originX = x + width / 2;
    const originY = y + height / 2;
    const left = region && region.x !== undefined ? region.x / image.width : 0;
    const top =
      region && region.start !== undefined ? region.start / image.height : 0;
    const uWidth =
      region && region.width !== undefined ? region.width / image.width : 1;
    const vHeight =
      region && region.height !== undefined ? region.height / image.height : 1;
    let offset = this.quads++ * 4 * floatsPerVertex;
    for (let index = 0; index < 4; index++) {
      const u = index >> 1;
      const v = index & 1;
      const dx = (u - 0.5) * width;
      const dy = (v - 0.5) * height;
      this.vertices[offset++] =
        (2 * (originX + dx * cosine - dy * sine)) / this.width - 1;
      this.vertices[offset++] =
        1 - (2 * (originY + dx * sine + dy * cosine)) / this.height;
      this.vertices[offset++] = left + (flipX ? 1 - u : u) * uWidth;
      this.vertices[offset++] = top + (flip ? 1 - v : v) * vHeight;
      this.vertices[offset++] = red;
      this.vertices[offset++] = green;
      this.vertices[offset++] = blue;
      this.vertices[offset++] = alpha;
      this.vertices[offset++] = slot;
    }
  }

  flush() {
    if (!this.quads) return;
    this.drawBatch(
      this.vertices.subarray(0, this.quads * 4 * floatsPerVertex),
      this.quads * 6,
    );
    this.quads = 0;
    this.batchTextures.length = 0;
    this.batchSlots.clear();
    this.drawCalls++;
  }

  end() {
    this.flush();
  }
}
