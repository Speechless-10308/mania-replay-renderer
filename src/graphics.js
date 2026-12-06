import { LocalizedError } from "./i18n.js";
import {
  floatsPerVertex,
  quadIndices,
  SpriteBatch,
  textureSlots,
} from "./sprite-batch.js";

const vertexSource = `
  attribute vec2 aPosition;
  attribute vec2 aUV;
  attribute vec4 aColor;
  attribute float aTexture;
  varying vec2 vUV;
  varying vec4 vColor;
  varying float vTexture;
  void main() {
    gl_Position = vec4(aPosition, 0.0, 1.0);
    vUV = aUV;
    vColor = aColor;
    vTexture = aTexture;
  }
`;
const samplers = Array.from(
  { length: textureSlots },
  (_, index) => `uTexture${index}`,
);
const fragmentSource = `
  precision mediump float;
  ${samplers.map((name) => `uniform sampler2D ${name};`).join("\n")}
  varying vec2 vUV;
  varying vec4 vColor;
  varying float vTexture;
  void main() {
    vec4 base;
    ${samplers
      .slice(0, -1)
      .map(
        (name, index) =>
          `if (vTexture < ${index + 0.5}) base = texture2D(${name}, vUV); else `,
      )
      .join("")}
    base = texture2D(${samplers[textureSlots - 1]}, vUV);
    gl_FragColor = base * vColor;
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

class WebGLSurface extends SpriteBatch {
  constructor(canvas, gl, width, height) {
    super(width, height);
    this.canvas = canvas;
    this.gl = gl;
    this.images = new Map();
    this.bound = [];
    this.viewportWidth = 0;
    this.viewportHeight = 0;
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertices.byteLength, gl.STREAM_DRAW);
    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, quadIndices, gl.STATIC_DRAW);
    for (const [name, size, offset] of [
      ["aPosition", 2, 0],
      ["aUV", 2, 2],
      ["aColor", 4, 4],
      ["aTexture", 1, 8],
    ]) {
      const attribute = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(
        attribute,
        size,
        gl.FLOAT,
        false,
        floatsPerVertex * 4,
        offset * 4,
      );
    }
    samplers.forEach((name, slot) =>
      gl.uniform1i(gl.getUniformLocation(program, name), slot),
    );
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
  }

  begin() {
    const { gl, canvas } = this;
    if (
      this.viewportWidth !== canvas.width ||
      this.viewportHeight !== canvas.height
    ) {
      this.viewportWidth = canvas.width;
      this.viewportHeight = canvas.height;
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    this.drawCalls = 0;
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  getTexture(image) {
    let texture = this.images.get(image);
    if (texture) return texture;
    const { gl } = this;
    texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    this.bound[0] = texture;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    this.images.set(image, texture);
    return texture;
  }

  drawBatch(vertices, indexCount) {
    const { gl, batchTextures } = this;
    for (let slot = 0; slot < textureSlots; slot++) {
      const texture = batchTextures[slot] || batchTextures[0];
      if (this.bound[slot] === texture) continue;
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      this.bound[slot] = texture;
    }
    if (this.blend !== this.additive) {
      gl.blendFunc(gl.ONE, this.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      this.blend = this.additive;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
  }

  clearTextures() {
    for (const texture of this.images.values()) this.gl.deleteTexture(texture);
    this.images.clear();
    this.bound.length = 0;
  }

  releaseTexture(image) {
    const texture = this.images.get(image);
    if (!texture) return;
    this.gl.deleteTexture(texture);
    this.images.delete(image);
  }

  dispose() {
    this.clearTextures();
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

class CanvasSurface {
  constructor(canvas, width, height) {
    this.canvas = canvas;
    this.width = width;
    this.height = height;
    this.context = canvas.getContext("2d", { alpha: false });
    this.tinted = new Map();
  }

  begin() {
    const { context, canvas, width, height } = this;
    context.setTransform(
      canvas.width / width,
      0,
      0,
      canvas.height / height,
      0,
      0,
    );
    context.fillStyle = "#000000";
    context.fillRect(0, 0, width, height);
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
    const { context } = this;
    context.save();
    context.globalAlpha = opacity;
    context.globalCompositeOperation = additive ? "lighter" : "source-over";
    const { rotation = 0, flipX = false, tint, region } = transform;
    if (tint) {
      let entry = this.tinted.get(image);
      if (!entry) {
        entry = {
          canvas: texture(image.width, image.height, () => {}),
          key: "",
        };
        this.tinted.set(image, entry);
      }
      const shade = tint.map(Math.round);
      const key = shade.join(",");
      if (key !== entry.key) {
        paintTint(entry.canvas.getContext("2d"), image, shade);
        entry.key = key;
      }
      image = entry.canvas;
    }
    context.translate(x + width / 2, y + height / 2);
    context.rotate(rotation);
    context.scale(flipX ? -1 : 1, flip ? -1 : 1);
    if (region) {
      context.drawImage(
        image,
        region.x === undefined ? 0 : region.x,
        region.start === undefined ? 0 : region.start,
        region.width === undefined ? image.width : region.width,
        region.height === undefined ? image.height : region.height,
        -width / 2,
        -height / 2,
        width,
        height,
      );
    } else {
      context.drawImage(image, -width / 2, -height / 2, width, height);
    }
    context.restore();
  }

  clearTextures() {
    this.tinted.clear();
  }

  end() {}
}

export function isSoftwareRenderer(description) {
  return /swiftshader|llvmpipe|softpipe|software raster|microsoft basic render|\bwarp\b/i.test(
    description,
  );
}

export function makeSurface(canvas, width, height, { gpuOnly = false } = {}) {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    failIfMajorPerformanceCaveat: gpuOnly,
    powerPreference: gpuOnly ? "high-performance" : "default",
  });
  if (gpuOnly) {
    const debug = gl && gl.getExtension("WEBGL_debug_renderer_info");
    if (
      !gl ||
      (debug &&
        isSoftwareRenderer(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)))
    ) {
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      throw new LocalizedError("浏览器无法建立硬件 WebGL 上下文。");
    }
  }
  return gl
    ? new WebGLSurface(canvas, gl, width, height)
    : new CanvasSurface(canvas, width, height);
}

export function texture(width, height, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext("2d"));
  return canvas;
}

export function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  const right = x + width;
  const bottom = y + height;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(right, y, right, bottom, r);
  ctx.arcTo(right, bottom, x, bottom, r);
  ctx.arcTo(x, bottom, x, y, r);
  ctx.arcTo(x, y, right, y, r);
  ctx.closePath();
}

function paintTint(ctx, image, tint) {
  ctx.clearRect(0, 0, image.width, image.height);
  ctx.drawImage(image, 0, 0);
  const colors = ctx.getImageData(0, 0, image.width, image.height);
  const { data } = colors;
  for (let i = 0; i < data.length; i += 4) {
    for (let channel = 0; channel < 4; channel++) {
      data[i + channel] *= tint[channel] / 255;
    }
  }
  ctx.putImageData(colors, 0, 0);
}
