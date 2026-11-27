import { makeSurface, texture } from "./graphics.js";
import { FADE_IN, FLASHLIGHT, HIDDEN, upperBound } from "./format.js";
import { makeScrollMap } from "./beatmap.js";
import { BURST_LIFETIME, clamp01, judgementPose } from "./replay-effects.js";
import { failureFallTime } from "./results-transition.js";
import { stableScrollSpeed } from "./scroll-speed.js";
import { SkinAnimation } from "./skin-animation.js";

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

function coverTimeline(events, rate) {
  // Stable's cover spans 160–400 px at reference height 768. It gains size
  // immediately and loses two reference pixels per 60 Hz frame.
  const shrink = 0.12 / (1.6 * rate);
  const points = [{ time: -Infinity, size: 100, target: 100 }];
  for (const { time, combo } of events) {
    const previous = points[points.length - 1];
    const target = Math.min(400, 160 + Math.floor(combo / 2)) / 1.6;
    if (target === previous.target) continue;
    const size = Math.max(
      target,
      previous.target,
      previous.size - (time - previous.time) * shrink,
    );
    points.push({ time, size, target });
  }
  return { points, shrink };
}

function fallingPlayfield(surface, stage, elapsed) {
  const progress = clamp01(elapsed / failureFallTime);
  const opacity = 1 - progress ** 2;
  const hit = stage.upsideDown ? HEIGHT - stage.hit : stage.hit;
  const lanes = stage.columns.map(({ left, width }, index, columns) => {
    const side = (index + 0.5) / columns.length - 0.5;
    const rotation = (side * 1.25 + (index % 2 ? 0.15 : -0.15)) * progress;
    return {
      right: left + width,
      center: left + width / 2,
      x: side * 120 * progress,
      y: (480 - 140 * Math.abs(side)) * progress ** 2,
      rotation,
      sin: Math.sin(rotation),
      cos: Math.cos(rotation),
    };
  });
  return {
    draw(image, x, y, w, h, alpha = 1, additive, flip, transform) {
      const centerX = x + w / 2;
      const centerY = y + h / 2;
      const lane =
        lanes.find((lane) => centerX < lane.right) || lanes[lanes.length - 1];
      const dx = centerX - lane.center;
      const dy = centerY - hit;
      surface.draw(
        image,
        lane.center + dx * lane.cos - dy * lane.sin + lane.x - w / 2,
        hit + dx * lane.sin + dy * lane.cos + lane.y - h / 2,
        w,
        h,
        alpha * opacity,
        additive,
        flip,
        { ...transform, rotation: (transform?.rotation || 0) + lane.rotation },
      );
    },
  };
}

export class ReplayRenderer {
  constructor(canvas, { surface, gpuOnly = false } = {}) {
    this.canvas = canvas;
    this.surface = surface || makeSurface(canvas, WIDTH, HEIGHT, { gpuOnly });
    this.backend =
      this.surface.backend || (this.surface.gl ? "WebGL" : "Canvas 2D");
    this.colors = new Map();
    this.bodyTiles = new WeakMap();
    this.scrollSpeed = null;
    this.scrollDirection = "skin";
    this.fullFlashlightView = false;
  }

  async prepare(skin, keys) {
    const comboPrefix = skin.config.fonts.get("comboprefix") || "score";
    const comboOverlap = Number(skin.config.fonts.get("combooverlap"));
    const [stage, digits, star, burstSprites] = await Promise.all([
      skin.stage(keys, Math.ceil(WIDTH)),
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

  setScrollDirection(direction = "skin") {
    this.scrollDirection = direction;
    const stage = this.assets?.stage;
    const upsideDown =
      direction === "skin" ? stage?.upsideDown : direction === "up";
    this.stage =
      stage && stage.upsideDown !== upsideDown
        ? { ...stage, upsideDown }
        : stage;
  }

  set(model, assets) {
    this.bottomAnimation?.dispose();
    this.bottomAnimation = assets?.stage.bottom?.length
      ? new SkinAnimation(assets.stage.bottom, {
          releaseTexture: (image) => this.surface.releaseTexture?.(image),
        })
      : null;
    this.surface.clearTextures();
    this.colors.clear();
    this.assets = assets;
    this.setScrollDirection(this.scrollDirection);
    this.model = model;
    if (!model) return;
    const scroll = makeScrollMap(model.map);
    let maxEnd = -Infinity;
    this.scroll = scroll;
    this.scrollSettings = stableScrollSpeed(
      model.replay,
      scroll.baseBeat,
      model.effects.rate,
    );
    this.cover =
      model.replay.mods & (HIDDEN | FADE_IN)
        ? coverTimeline(model.simulation.events, model.effects.rate)
        : null;
    this.notes = model.simulation.notes.map((note, order) => {
      const start = scroll.position(note.time);
      const stop = scroll.position(note.end);
      return {
        ...note,
        start,
        stop,
        low: Math.min(start, stop),
        high: Math.max(start, stop),
        order,
      };
    });
    if (scroll.reverse) this.notes.sort((a, b) => a.low - b.low);
    for (const note of this.notes) {
      maxEnd = Math.max(maxEnd, note.high);
      note.maxEnd = maxEnd;
    }
    this.bars = scroll.bars.map(scroll.position);
    if (scroll.reverse) this.bars.sort((a, b) => a - b);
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

  drawVisibility(time, stage) {
    if (!this.cover) return;
    const { map, replay } = this.model;
    const { points, shrink } = this.cover;
    const point = points[upperBound(points, time, (item) => item.time) - 1];
    const cover = Math.max(
      point.target,
      point.size - (time - point.time) * shrink,
    );
    const breaks = map.breaks || [];
    const rest = breaks[upperBound(breaks, time, (item) => item.start) - 1];
    const opacity = !rest
      ? clamp01((time - map.first + 2200) / 625)
      : time < rest.end
        ? clamp01(1 - (time - rest.start) / 1000)
        : clamp01((time - rest.end) / 625);
    const hidden = Boolean(replay.mods & HIDDEN);
    const feather = 20;
    const edge = hidden ? stage.hit - cover - feather : cover + feather;
    this.drawCover(
      stage.start,
      stage.end - stage.start,
      edge,
      feather,
      hidden,
      opacity,
      stage.upsideDown,
    );
  }

  drawCover(x, width, edge, feather, below, opacity, upsideDown = false) {
    if (opacity <= 0) return;
    if (!this.coverGradient) {
      this.coverGradient = texture(1, 128, (ctx) => {
        const gradient = ctx.createLinearGradient(0, 0, 0, 128);
        gradient.addColorStop(0, "#000");
        gradient.addColorStop(1, "#0000");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 1, 128);
      });
    }
    if (upsideDown) {
      edge = HEIGHT - edge;
      below = !below;
    }
    const solid = below ? edge + feather : edge - feather;
    const height = below ? HEIGHT - solid : solid;
    if (height > 0)
      this.rect(x, below ? solid : 0, width, height, "#000", opacity);
    this.surface.draw(
      this.coverGradient,
      x,
      below ? edge : solid,
      width,
      feather,
      opacity,
      false,
      below,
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

  drawKeys(stage, keys, keyAges) {
    const { surface } = this;
    for (const [i, column] of stage.columns.entries()) {
      // Stable switches back to the idle receptor 80 chart ms after release.
      const pressed = Boolean(keys & (1 << i)) || keyAges?.[i] < 80;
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
          stage.upsideDown ? HEIGHT - stage.hit - 1.5 : stage.hit,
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

  drawNote(note, column, stage, time, location, speed) {
    const hold = note.end > note.time;
    const span = note.spans.find(([start, end]) => time >= start && time < end);
    const head = span ? stage.hit : stage.hit - (note.start - location) * speed;
    const tail = stage.hit - (note.stop - location) * speed;
    const screen = (value) => (stage.upsideDown ? HEIGHT - value : value);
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
          1,
          false,
          flipped,
        );
      else {
        this.rect(column.left + 1, y, column.width - 2, height, column.tint);
        this.rect(column.left + 2, y, column.width - 4, 1, "#ffffff", 0.72);
      }
    };
    const headSprite = frameAt(hold ? column.head : column.note, time);
    const reversedHold = note.stop < note.start;
    if (hold && (reversedHold ? tail > head : tail < head)) {
      // The body attaches to the centre of the head art, including its transparent padding.
      const inset = noteHeight(headSprite) / 2;
      const y = Math.min(screen(head - inset), screen(tail - inset));
      const height = Math.abs(head - tail);
      const body = frameAt(column.body, span ? time - span[0] : 0, 1000 / 30);
      if (body) this.drawBody(body, column, stage, y, y + height, 1);
      else
        this.rect(
          column.left + column.width * 0.16,
          y,
          column.width * 0.68,
          height,
          column.tint,
          span ? 0.8 : 0.46,
        );
      drawHead(
        tail,
        frameAt(column.tail, time),
        (!stage.upsideDown || !column.flipTail) !== reversedHold,
      );
    }
    drawHead(
      head,
      headSprite,
      stage.upsideDown && (hold ? column.flipHead : column.flipNote),
    );
  }

  drawComboBursts(time, hit) {
    const { star, burstSprites, randomBurst } = this.assets;
    const { stage } = this;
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

  render(time, state, drawOverlay, fall = null) {
    const { surface } = this;
    surface.begin();
    if (this.model && this.assets) {
      if (fall === null || fall <= 0) this.drawPlayfield(time, state);
      else if (fall < failureFallTime) {
        this.surface = fallingPlayfield(surface, this.stage, fall);
        try {
          this.drawPlayfield(time, state);
        } finally {
          this.surface = surface;
        }
      }
      if (
        this.model.replay.mods & FLASHLIGHT &&
        (fall === null || fall < failureFallTime)
      ) {
        const opacity = this.fullFlashlightView ? 0.4 : 1;
        // The stable mania band is fixed in screen space, with a linear fade
        // on each side of the centre (about 108 px each at 1080p).
        this.drawCover(0, WIDTH, 231, 48, false, opacity);
        this.drawCover(0, WIDTH, 231, 48, true, opacity);
      }
      if (drawOverlay) drawOverlay(time, state);
    }
    surface.end();
  }

  drawPlayfield(time, state) {
    const { surface, stage } = this;
    const { digits, comboOverlap, comboScale } = this.assets;
    const { simulation, effects } = this.model;
    const width = stage.end - stage.start;
    const center = stage.start + width / 2;
    const hit = stage.upsideDown ? HEIGHT - stage.hit : stage.hit;
    const visualY = (value) => (stage.upsideDown ? HEIGHT - value : value);
    const position = this.scroll.position(time);
    const { recordedScale, scalePerStep } = this.scrollSettings;
    const speed =
      this.scrollSpeed === null
        ? recordedScale
        : this.scrollSpeed * scalePerStep;
    const windowBefore = position - (HEIGHT - stage.hit + 25) / speed;
    const windowAfter = position + (stage.hit + 25) / speed;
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
      const w = sprite ? sprite.width / 1.6 : 2;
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
      const y = visualY(stage.hit - (this.bars[index] - position) * speed);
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
      if (!light?.image) return;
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
    if (stage.keysUnderNotes) this.drawKeys(stage, state.keys, keyAges);
    if (stage.hint) {
      const height = stage.hint.height * 0.9;
      surface.draw(
        stage.hint.image,
        stage.start,
        hit - height / 2,
        width,
        height,
        0.9,
        false,
        stage.upsideDown,
      );
    }
    if (stage.judgementLine)
      this.rect(stage.start, hit, width, 1, stage.hitLine);
    const first = upperBound(this.notes, windowBefore, (note) => note.maxEnd);
    const last = upperBound(this.notes, windowAfter, (note) => note.low);
    if (this.scroll.reverse) {
      const visible = this.notes
        .slice(first, last)
        .filter((note) => note.removeAt > time && note.high >= windowBefore);
      visible.sort((a, b) => b.order - a.order);
      for (const note of visible)
        this.drawNote(
          note,
          stage.columns[note.column],
          stage,
          time,
          position,
          speed,
        );
    } else
      for (let index = last - 1; index >= first; index--) {
        const note = this.notes[index];
        if (note.removeAt <= time || note.high < windowBefore) continue;
        this.drawNote(
          note,
          stage.columns[note.column],
          stage,
          time,
          position,
          speed,
        );
      }
    this.drawVisibility(time, stage);
    if (!stage.keysUnderNotes) this.drawKeys(stage, state.keys, keyAges);
    const bottom = this.bottomAnimation?.frame(time);
    if (bottom) {
      // StageBottom uses native SD dimensions in the 480-high playfield.
      surface.draw(
        bottom.image,
        center - bottom.width / 2,
        stage.upsideDown ? 0 : HEIGHT - bottom.height,
        bottom.width,
        bottom.height,
      );
    }

    stage.columns.forEach((column, index) => {
      const held = Boolean(state.keys & (1 << index));
      const age = keyAges[index];
      if (!held && age >= 180) return;
      const effect = frameAt(held ? stage.lightL : stage.lightN, age);
      if (!effect?.image) return;
      const centerX = column.left + column.width / 2;
      const w = held ? column.holdLightWidth : column.tapLightWidth;
      const h = (w * effect.height) / effect.width;
      surface.draw(
        effect.image,
        centerX - w / 2,
        hit - h / 2,
        w,
        h,
        held ? 1 : 0.85 * (1 - age / 180),
        true,
        false,
        { flipX: stage.upsideDown },
      );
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
  }
}
