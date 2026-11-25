import { makeSurface, texture } from "./graphics.js";
import { upperBound } from "./format.js";
import { makeScrollMap } from "./beatmap.js";
import { BURST_LIFETIME, clamp01, judgementPose } from "./replay-effects.js";

export const WIDTH = (480 * 16) / 9;
export const HEIGHT = 480;
export const HIT_LABEL = {
  320: "MAX",
  300: "300",
  200: "200",
  100: "100",
  50: "50",
  0: "MISS",
};
export const HIT_COLOR = {
  320: "#68e4fb",
  300: "#ffcf75",
  200: "#99e788",
  100: "#83baff",
  50: "#a8b0bd",
  0: "#ff7c97",
};

function frameAt(frames, elapsed, fps = 60) {
  if (!frames.length) return null;
  return frames[
    Math.floor((Math.max(0, elapsed) * fps) / 1000) % frames.length
  ];
}

export class ReplayRenderer {
  constructor(canvas, { surface, gpuOnly = false } = {}) {
    this.canvas = canvas;
    this.surface = surface || makeSurface(canvas, WIDTH, HEIGHT, { gpuOnly });
    this.backend =
      this.surface.backend || (this.surface.gl ? "WebGL" : "Canvas 2D");
    this.colors = new Map();
    this.bodyTiles = new WeakMap();
    this.scrollSpeed = 0.98;
    this.glow = texture(128, 128, (ctx) => {
      const gradient = ctx.createRadialGradient(64, 64, 1, 64, 64, 64);
      gradient.addColorStop(0, "#ffffffed");
      gradient.addColorStop(0.25, "#d8efffa3");
      gradient.addColorStop(1, "#d8efff00");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
    });
  }

  async prepare(skin, keys) {
    const comboPrefix = skin.config.fonts.get("comboprefix") || "score";
    const comboOverlap = Number(skin.config.fonts.get("combooverlap"));
    const [stage, digits, star, burstSprites] = await Promise.all([
      skin.stage(keys),
      Promise.all(
        Array.from({ length: 10 }, async (_, digit) => {
          const sprite = await skin.load(`${comboPrefix}-${digit}`);
          if (sprite) return sprite;
          const image = texture(44, 64, (ctx) => {
            ctx.font = "700 60px monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#eef0f6";
            ctx.fillText(String(digit), 22, 32);
          });
          return { image, width: 32, height: 46 };
        }),
      ),
      skin.load("star2"),
      skin.animation("comboburst-mania"),
    ]);
    const averageWidth =
      stage.columns.reduce((sum, column) => sum + column.width, 0) /
      stage.columns.length;
    return {
      stage,
      digits,
      comboScale: 0.5625 * Math.min(1, averageWidth / 30),
      comboOverlap: Number.isFinite(comboOverlap) ? comboOverlap : 0,
      star,
      burstSprites,
      randomBurst: skin.config.general.get("comboburstrandom") === "1",
    };
  }

  set(model, assets) {
    this.surface.clearTextures();
    this.colors.clear();
    this.assets = assets;
    this.model = model;
    if (!model) return;
    const scroll = makeScrollMap(model.map);
    let maxEnd = -Infinity;
    this.scroll = scroll;
    this.notes = model.simulation.notes.map((note) => {
      const start = scroll.position(note.time);
      const end = scroll.position(note.end);
      maxEnd = Math.max(maxEnd, end);
      return { ...note, start, stop: end, maxEnd };
    });
    this.bars = scroll.bars.map(scroll.position);
  }

  rect(x, y, width, height, color, opacity = 1, additive = false) {
    if (!this.colors.has(color)) {
      this.colors.set(
        color,
        texture(1, 1, (ctx) => {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
        }),
      );
    }
    this.surface.draw(
      this.colors.get(color),
      x,
      y,
      width,
      height,
      opacity,
      additive,
    );
  }

  label(text, x, y, height, color, { scale, alpha, rotation }) {
    const id = `${height}/${color}/${text}`;
    if (!this.colors.has(id)) {
      const font = `700 ${Math.round(height * 1.45)}px system-ui, sans-serif`;
      const measuring = texture(1, 1, (ctx) => {
        ctx.font = font;
      });
      const width =
        Math.ceil(measuring.getContext("2d").measureText(text).width) + 12;
      this.colors.set(
        id,
        texture(width, Math.ceil(2 * height), (ctx) => {
          ctx.font = font;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = color;
          ctx.fillText(text, width / 2, height);
        }),
      );
    }
    const label = this.colors.get(id);
    const width = (label.width / 2) * scale;
    this.surface.draw(
      label,
      x - width / 2,
      y - (height * scale) / 2,
      width,
      height * scale,
      alpha,
      false,
      false,
      { rotation },
    );
  }

  drawKeys(stage, keys) {
    const { surface } = this;
    for (const [i, column] of stage.columns.entries()) {
      const pressed = Boolean(keys & (1 << i));
      const sprite = pressed ? column.pressed || column.key : column.key;
      const height = sprite ? sprite.height / 1.6 : HEIGHT - stage.hit;
      const y = stage.upsideDown ? 0 : HEIGHT - height;
      if (sprite)
        surface.draw(
          sprite.image,
          column.left,
          y,
          column.width,
          height,
          1,
          false,
          stage.upsideDown && (pressed ? column.flipPressed : column.flipKey),
        );
      else {
        this.rect(
          column.left + 1,
          y,
          column.width - 2,
          height,
          pressed ? column.tint : "#151d2b",
          pressed ? 0.78 : 1,
        );
        this.rect(
          column.left + 1,
          stage.upsideDown ? stage.hit - 1 : stage.hit,
          column.width - 2,
          1.5,
          column.tint,
          pressed ? 1 : 0.4,
        );
      }
    }
  }

  drawBody(sprite, column, stage, start, stop, opacity) {
    const height = stop - start;
    const { image } = sprite;
    if (!image || height <= 0) return;
    const { bodyStyle } = column;
    const flip = stage.upsideDown && column.flipBody;
    const pixelsPerUnit =
      bodyStyle === 0
        ? image.height / height
        : (1.6 * image.height) / sprite.height;
    const visibleStart = Math.max(0, start);
    const visibleEnd = Math.min(HEIGHT, stop);
    if (visibleStart >= visibleEnd) return;
    const sourceHeight = height * pixelsPerUnit;
    const sourceStart =
      bodyStyle === 2
        ? image.height - sourceHeight
        : bodyStyle === 4
          ? (image.height - sourceHeight) / 2
          : 0;
    const firstRow =
      sourceStart +
      (flip ? stop - visibleEnd : visibleStart - start) * pixelsPerUnit;
    const lastRow =
      sourceStart +
      (flip ? stop - visibleStart : visibleEnd - start) * pixelsPerUnit;

    // Keep one source row on each side of a tile so linear filtering across a join
    // uses the same pixels as it would on the full-resolution texture.
    const tileRows = 2046;
    if (!this.bodyTiles.has(image)) this.bodyTiles.set(image, new Map());
    const tiles = this.bodyTiles.get(image);
    const needsTiles = image.height > tileRows + 2;
    for (let row = firstRow; lastRow - row > 1e-7;) {
      const periodStart = Math.floor(row / image.height) * image.height;
      const sourceRow = row - periodStart;
      const tileStart = needsTiles
        ? Math.floor(sourceRow / tileRows) * tileRows
        : 0;
      const tileEnd = needsTiles
        ? Math.min(tileStart + tileRows, image.height)
        : image.height;
      const cropStart = needsTiles ? Math.max(0, tileStart - 1) : 0;
      const cropEnd = needsTiles
        ? Math.min(image.height, tileEnd + 1)
        : image.height;
      const end = Math.min(lastRow, periodStart + tileEnd);
      const rows = end - row;
      if (rows <= 0) break;
      if (needsTiles && !tiles.has(tileStart)) {
        const cropHeight = cropEnd - cropStart;
        tiles.set(
          tileStart,
          texture(image.width, cropHeight, (ctx) => {
            ctx.drawImage(
              image,
              0,
              cropStart,
              image.width,
              cropHeight,
              0,
              0,
              image.width,
              cropHeight,
            );
          }),
        );
      }
      this.surface.draw(
        needsTiles ? tiles.get(tileStart) : image,
        column.left,
        flip
          ? stop - (end - sourceStart) / pixelsPerUnit
          : start + (row - sourceStart) / pixelsPerUnit,
        column.width,
        rows / pixelsPerUnit,
        opacity,
        false,
        flip,
        { region: { start: sourceRow - cropStart, height: rows } },
      );
      row = end;
    }
  }

  drawNote(note, column, stage, time, location) {
    const hold = note.end > note.time;
    const span = note.spans.find(([start, end]) => time >= start && time < end);
    const head = span
      ? stage.hit
      : stage.hit - (note.start - location) * this.scrollSpeed;
    const tail = stage.hit - (note.stop - location) * this.scrollSpeed;
    const screen = (value) => (stage.upsideDown ? HEIGHT - value : value);
    const opacity =
      this.model.replay.mods & (1 << 3)
        ? Math.max(0.04, Math.min(1, (stage.hit - head) / 125))
        : this.model.replay.mods & (1 << 20)
          ? Math.max(0, Math.min(1, (head - stage.hit + 125) / 85))
          : 1;
    const noteHeight = (sprite) =>
      sprite ? (stage.noteHeightScale * sprite.height) / sprite.width : 6.2;
    const drawHead = (position, sprite, flipped) => {
      const height = noteHeight(sprite);
      const y = screen(position) - (stage.upsideDown ? 0 : height);
      if (sprite)
        this.surface.draw(
          sprite.image,
          column.left,
          y,
          column.width,
          height,
          opacity,
          false,
          flipped,
        );
      else {
        this.rect(
          column.left + 1,
          y,
          column.width - 2,
          height,
          column.tint,
          opacity,
        );
        this.rect(
          column.left + 2,
          y,
          column.width - 4,
          1,
          "#ffffff",
          opacity * 0.72,
        );
      }
    };
    const headSprite = frameAt(hold ? column.head : column.note, time);
    if (hold && tail < head) {
      // The body attaches to the centre of the head art, including its transparent padding.
      const inset = noteHeight(headSprite) / 2;
      const y = Math.min(screen(head - inset), screen(tail - inset));
      const height = head - tail;
      const body = frameAt(column.body, span ? time - span[0] : 0, 1000 / 30);
      if (body) this.drawBody(body, column, stage, y, y + height, opacity);
      else
        this.rect(
          column.left + column.width * 0.16,
          y,
          column.width * 0.68,
          height,
          column.tint,
          opacity * (span ? 0.8 : 0.46),
        );
      drawHead(
        tail,
        frameAt(column.tail, time),
        !stage.upsideDown || !column.flipTail,
      );
    }
    drawHead(
      head,
      headSprite,
      stage.upsideDown && (hold ? column.flipHead : column.flipNote),
    );
  }

  drawComboBursts(time, hit) {
    const { stage, star, burstSprites, randomBurst } = this.assets;
    const { effects } = this.model;
    const { rate, bursts } = effects;
    const first = upperBound(
      bursts,
      time - BURST_LIFETIME * rate,
      (burst) => burst.time,
    );
    for (let i = first; i < bursts.length && bursts[i].time <= time; i++) {
      const burst = bursts[i];
      const age = (time - burst.time) / rate;
      if (burstSprites.length && age < 900) {
        const index = randomBurst
          ? Math.floor(burst.variant * burstSprites.length)
          : burst.sequence % burstSprites.length;
        const sprite = burstSprites[index];
        const right =
          stage.comboBurstStyle === "both"
            ? burst.side > 0
            : stage.comboBurstStyle === "right";
        const h = Math.min(HEIGHT, sprite.height * 0.5);
        const w = (h / sprite.height) * sprite.width;
        const reveal = 1 - (1 - clamp01(age / 130)) ** 2;
        const alpha = 1 - clamp01((age - 470) / 430);
        const x = right
          ? stage.end - w * (1 - reveal)
          : stage.start - w * reveal;
        this.surface.draw(
          sprite.image,
          x,
          HEIGHT - h,
          w,
          h,
          alpha,
          false,
          false,
          { flipX: right },
        );
      }
      if (!star) continue;
      for (const particle of burst.particles) {
        const elapsed = age - particle.delay;
        if (elapsed < 0 || elapsed >= particle.lifespan) continue;
        const seconds = elapsed / 1000;
        const progress = elapsed / particle.lifespan;
        const edge = particle.side < 0 ? stage.start : stage.end;
        const x = edge + particle.side * particle.horizontal * seconds;
        const vertical = particle.vertical * seconds + 165 * seconds ** 2;
        const y = hit + (stage.upsideDown ? -vertical : vertical);
        const w = star.width * particle.size;
        const h = star.height * particle.size;
        this.surface.draw(
          star.image,
          x - w / 2,
          y - h / 2,
          w,
          h,
          particle.alpha * (1 - progress) ** 3,
          true,
          false,
          { rotation: particle.angle + particle.spin * seconds },
        );
      }
    }
  }

  render(time, state, drawOverlay) {
    const { surface } = this;
    surface.begin();
    if (!this.model || !this.assets) {
      surface.end();
      return;
    }
    const { stage, digits, comboOverlap, comboScale } = this.assets;
    const { simulation, effects } = this.model;
    const width = stage.end - stage.start;
    const center = stage.start + width / 2;
    const hit = stage.upsideDown ? HEIGHT - stage.hit : stage.hit;
    const visualY = (value) => (stage.upsideDown ? HEIGHT - value : value);
    const position = this.scroll.position(time);
    const windowBefore =
      position - (HEIGHT - stage.hit + 25) / this.scrollSpeed;
    const windowAfter = position + (stage.hit + 25) / this.scrollSpeed;
    this.drawComboBursts(time, hit);
    this.rect(stage.start, 0, width, HEIGHT, "#000000");
    stage.columns.forEach((column) => {
      this.rect(column.left, 0, column.width, HEIGHT, column.backdrop);
      this.rect(
        column.left,
        0,
        column.markerWidth,
        HEIGHT,
        stage.separator,
        0.8,
      );
    });
    this.rect(
      stage.end - stage.lastLineWidth,
      0,
      stage.lastLineWidth,
      HEIGHT,
      stage.separator,
      0.8,
    );
    for (const [sprite, left] of [
      [stage.left, true],
      [stage.right, false],
    ]) {
      const w = sprite ? (HEIGHT * sprite.width) / sprite.height : 2;
      const x = left ? stage.start - w : stage.end;
      if (sprite) surface.draw(sprite.image, x, 0, w, HEIGHT);
      else this.rect(x, 0, w, HEIGHT, "#879db5", 0.6);
    }
    const barStart = upperBound(this.bars, windowBefore);
    for (
      let index = barStart;
      index < this.bars.length && this.bars[index] <= windowAfter;
      index++
    ) {
      const y = visualY(
        stage.hit - (this.bars[index] - position) * this.scrollSpeed,
      );
      this.rect(stage.start, y, width, stage.lineWidth, stage.barline, 0.7);
    }
    const keyAges = simulation.inputs.map((input) => {
      const edge = input[upperBound(input, time, (event) => event.time) - 1];
      return edge ? time - edge.time : Infinity;
    });
    stage.columns.forEach((column, index) => {
      const held = Boolean(state.keys & (1 << index));
      const age = keyAges[index];
      if (!held && age >= 130) return;
      const light = frameAt(stage.stageLight, age, stage.stageLightFrameRate);
      if (!light) return;
      const height = light.height / 1.6;
      surface.draw(
        light.image,
        column.left,
        visualY(stage.lightY) - (stage.upsideDown ? 0 : height),
        column.width,
        height,
        held ? 0.68 : 0.65 * (1 - age / 130),
        true,
        stage.upsideDown,
        { tint: column.glow || undefined },
      );
    });
    if (stage.keysUnderNotes) this.drawKeys(stage, state.keys);
    if (stage.hint) {
      const height = (width * stage.hint.height) / stage.hint.width;
      surface.draw(
        stage.hint.image,
        stage.start,
        hit - height / 2,
        width,
        height,
        1,
        false,
        stage.upsideDown,
      );
    }
    if (stage.judgementLine)
      this.rect(stage.start, hit, width, 1, stage.hitLine);
    const first = upperBound(this.notes, windowBefore, (note) => note.maxEnd);
    const last = upperBound(this.notes, windowAfter, (note) => note.start);
    for (let index = last - 1; index >= first; index--) {
      const note = this.notes[index];
      if (note.removeAt <= time || note.stop < windowBefore) continue;
      this.drawNote(note, stage.columns[note.column], stage, time, position);
    }
    if (!stage.keysUnderNotes) this.drawKeys(stage, state.keys);
    const bottom = frameAt(stage.bottom, time);
    if (bottom) {
      const width = bottom.width / 1.6;
      const height = bottom.height / 1.6;
      surface.draw(
        bottom.image,
        center - width / 2,
        stage.upsideDown ? 0 : HEIGHT - height,
        width,
        height,
        1,
        false,
        stage.upsideDown,
      );
    }

    stage.columns.forEach((column, index) => {
      const held = Boolean(state.keys & (1 << index));
      const age = keyAges[index];
      const centerX = column.left + column.width / 2;
      if (held || age < 180) {
        const effect = held
          ? frameAt(stage.lightL, age)
          : frameAt(stage.lightN, age);
        const w = held ? column.holdLightWidth : column.tapLightWidth;
        const h = effect ? (w * effect.height) / effect.width : w;
        surface.draw(
          effect ? effect.image : this.glow,
          centerX - w / 2,
          hit - h / 2,
          w,
          h,
          held ? 1 : 0.85 * (1 - age / 180),
          true,
          false,
          { flipX: stage.upsideDown },
        );
      }
    });

    const hitEvent = simulation.hits[state.hitIndex - 1];
    const age = hitEvent ? (time - hitEvent.time) / effects.rate : Infinity;
    if (age < 220) {
      const pose = judgementPose(
        hitEvent.result,
        age,
        hitEvent.noteId,
        effects.judgementAlphas[state.hitIndex - 1],
      );
      const sprite = frameAt(stage.judgements.get(hitEvent.result), age);
      const y = visualY(stage.judgementY);
      if (sprite) {
        const w = sprite.width * 0.5 * pose.scale;
        const h = sprite.height * 0.5 * pose.scale;
        surface.draw(
          sprite.image,
          center - w / 2,
          y - h / 2,
          w,
          h,
          pose.alpha,
          false,
          false,
          { rotation: pose.rotation },
        );
      } else
        this.label(
          HIT_LABEL[hitEvent.result],
          center,
          y,
          28,
          HIT_COLOR[hitEvent.result],
          pose,
        );
    }

    const combo = effects.comboAt(time);
    if (combo) {
      const breaking = combo.color === "break";
      const tint = breaking
        ? stage.comboBreakColor
        : combo.holdMix > 0
          ? stage.comboHoldColor.map(
              (channel) => 255 + (channel - 255) * combo.holdMix,
            )
          : undefined;
      const parts = String(combo.value)
        .split("")
        .map((digit) => digits[Number(digit)]);
      const y = visualY(stage.comboY);
      const scaleX = comboScale * combo.scaleX;
      const scaleY = comboScale * combo.scaleY;
      const textWidth =
        parts.reduce((sum, part) => sum + part.width, 0) -
        comboOverlap * (parts.length - 1);
      let x = center + 2 - (textWidth * scaleX) / 2;
      parts.forEach((part) => {
        const height = part.height * scaleY;
        surface.draw(
          part.image,
          x,
          y - height / 2,
          part.width * scaleX,
          height,
          combo.alpha,
          breaking,
          false,
          { tint },
        );
        x += (part.width - comboOverlap) * scaleX;
      });
    }
    if (drawOverlay) drawOverlay(time, state);
    surface.end();
  }
}
