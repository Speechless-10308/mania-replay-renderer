import { texture } from "./graphics.js";
import { formatAccuracy, replayScore } from "./replay-score.js";
import { plotHitErrorMeter } from "./hit-error-meter.js";
import { numberGlyphs, rankBadge } from "./skin-display.js";
import { HIT_COLOR, HIT_LABEL, HEIGHT } from "./renderer.js";
import { createLazerResults } from "./lazer-results.js";
import {
  lazerHudMargin,
  lazerModGap,
  lazerModTop,
  lazerScreenUnit,
} from "./lazer-mod-flow.js";
import {
  rankingAccuracy,
  rankingCombo,
  rankingHitOrder,
  rankingHitPosition,
  rankingNumberOptions,
  rankingNumberOrigin,
  rankingScore,
} from "./ranking-layout.js";

const scale = HEIGHT / 1080;
const font = '"Replay Aller", "Segoe UI", sans-serif';

function fallbackGlyph(character) {
  const width = character === "." ? 14 : character === "%" ? 40 : 34;
  const height = 46;
  const image = texture(width * 2, height * 2, (ctx) => {
    ctx.scale(2, 2);
    ctx.font = `400 45px ${font}`;
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(character, width / 2, height / 2, width);
  });
  return { width, height, image };
}

function drawLabel(
  ctx,
  text,
  x,
  y,
  size,
  { weight = 300, color = "#fff", align = "left", maxWidth = 1920 } = {},
) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  ctx.fillStyle = color;
  ctx.fillText(text, x, y, maxWidth);
}

function resultScreen(snapshot, numbers, image, bar) {
  const { model, skin, result } = snapshot;
  const { simulation, replay } = model;
  const {
    score,
    counts,
    combo: maxCombo,
    rank: ranking,
    accuracy,
  } = result.score ||
  replayScore(
    replay,
    model.scoringMode || "stable",
    simulation.failureTime === null ? simulation : null,
  );
  const layers = [];
  const picture = (
    source,
    x,
    y,
    width = source.width,
    height = source.height,
  ) => layers.push(() => image(source, x, y, width, height));
  const fill = (x, y, w, h, color) => layers.push(() => bar(x, y, w, h, color));
  const measure = document.createElement("canvas").getContext("2d");
  const label = (text, x, y, size, options = {}) => {
    if (!text) return;
    measure.font = `${options.weight || 300} ${size}px ${font}`;
    const width =
      Math.ceil(
        Math.min(options.maxWidth || 1920, measure.measureText(text).width),
      ) + 4;
    const height = Math.ceil(size * 1.3);
    const source = texture(width, height, (ctx) => {
      drawLabel(ctx, text, 0, 0, size, { ...options, align: "left" });
    });
    const left =
      options.align === "right"
        ? x - width
        : options.align === "center"
          ? x - width / 2
          : x;
    picture(source, left, y);
  };
  fill(0, 0, 1920, 1080, "#111522");
  const background = model.background;
  if (background) {
    const zoom = Math.max(1920 / background.width, 1080 / background.height);
    const width = background.width * zoom;
    const height = background.height * zoom;
    picture(background, (1920 - width) / 2, (1080 - height) / 2, width, height);
  }
  fill(0, 0, 1920, 1080, "#0005");
  fill(0, 0, 1920, 135, "#000c");
  label(result.title, 7, 3, 40, { maxWidth: 1528 });
  label(result.creator, 7, 48, 30);
  label(result.byline, 7, 79, 30);
  const draw = (sprite, x, y, zoom = 1) => {
    if (sprite?.image)
      picture(sprite.image, x, y, sprite.width * zoom, sprite.height * zoom);
  };
  const art = (name) => skin.art.get(name);
  const size = 1.40625;
  const header = art("ranking-title");
  if (header) draw(header, 1876 - header.width * size, 0, size);
  else label("Ranking", 1876, 0, 160, { align: "right" });

  const panel = art("ranking-panel");
  if (panel) draw(panel, 0, 144, size);
  else {
    fill(14, 158, 846, 99, "#dfcaa3");
    fill(14, 278, 846, 562, "#3979c7");
    label("Score", 26, 164, 91, { color: "#af935e" });
    label("Results", 26, 286, 91, { color: "#265caa" });
  }

  const drawNumber = (value, placement) => {
    const run = numbers(value, rankingNumberOptions(placement));
    const { x, y } = rankingNumberOrigin(placement, run);
    const { zoom } = placement;
    for (const item of run.positions)
      draw(item.glyph, x + item.x * zoom, y + item.y * zoom, zoom);
  };
  drawNumber(String(score).padStart(7, "0"), rankingScore);
  for (const [index, result] of rankingHitOrder.entries()) {
    const { left: x, top, number } = rankingHitPosition(index);
    const y = top + 50;
    const icon = skin.results.get(result);
    if (icon)
      draw(
        icon,
        x + 90 - (icon.width * size) / 4,
        y - (icon.height * size) / 4,
        size / 2,
      );
    else
      label(HIT_LABEL[result], x + 90, y - 23, 48, {
        align: "center",
        weight: 600,
        color: HIT_COLOR[result],
      });
    drawNumber(`${counts[result] || 0}×`, {
      ...number,
      x: x + number.x,
      y: top + number.y,
    });
  }
  const combo = art("ranking-maxcombo");
  const acc = art("ranking-accuracy");
  if (combo) draw(combo, 11, 675, size);
  else label("Combo", 11, 675, 69);
  if (acc) draw(acc, 405, 675, size);
  else label("Accuracy", 405, 675, 69);
  drawNumber(`${maxCombo}×`, rankingCombo);
  drawNumber(formatAccuracy(accuracy, model.scoringMode), rankingAccuracy);

  const badge = rankBadge(skin, ranking, replay.mods);
  if (badge)
    draw(
      badge,
      1651 - (badge.width * size) / 2,
      451 - (badge.height * size) / 2,
      size,
    );
  else
    label(ranking, 1651, 157, 570, {
      align: "center",
      weight: 700,
      color: "#ff7e35",
    });
  const rankingMods = skin.lazerMods
    ? [...skin.modSprites].reverse()
    : skin.modSprites;
  let modRight = 1880;
  for (const [mod, sprite] of rankingMods) {
    const height = skin.lazerMods ? 67.5 : 94;
    const width =
      skin.lazerMods && sprite
        ? (height * sprite.width) / sprite.height
        : height;
    const x = modRight - width;
    if (sprite) draw(sprite, x, 537, width / sprite.width);
    else label(mod, x + width / 2, 560, 25, { align: "center" });
    modRight = x - 5;
  }
  const graph = art("ranking-graph");
  if (graph?.image) picture(graph.image, 360, 855, 446, 214);
  if (result.graph) picture(result.graph, 360, 855);
  return () => {
    for (const draw of layers) draw();
  };
}

export function createVideoOverlay(renderer, snapshot, settings) {
  const { skin, profile, model } = snapshot;
  const digits = new Map(skin.digits);
  const stableDigits = new Map(skin.stableDigits);
  for (const char of "0123456789.%×") {
    if (digits.get(char)) continue;
    const sprite = fallbackGlyph(char);
    digits.set(char, sprite);
    stableDigits.set(char, sprite);
  }
  const display = { ...skin, digits, stableDigits };
  const numbers = (value, options) =>
    numberGlyphs(value, display, { ...options, profile });
  const { surface } = renderer;
  const image = (source, x, y, w, h, opacity = 1, flip = false, transform) =>
    surface.draw(
      source,
      x * scale,
      y * scale,
      w * scale,
      h * scale,
      opacity,
      false,
      flip,
      transform,
    );
  const bar = (x, y, w, h, color, opacity = 1, additive = false) =>
    renderer.rect(
      x * scale,
      y * scale,
      w * scale,
      h * scale,
      color,
      opacity,
      additive,
    );
  const numbersAt = (run, x, y, zoom) => {
    for (const { glyph, x: gx, y: gy } of run.positions)
      image(
        glyph.image,
        x + gx * zoom,
        y + gy * zoom,
        glyph.width * zoom,
        glyph.height * zoom,
      );
  };
  const arrow = texture(30, 14, (ctx) => {
    ctx.fillStyle = "#f2f8fb";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(30, 0);
    ctx.lineTo(15, 14);
    ctx.fill();
  });
  const rings = new Map();
  const mods = skin.modSprites.map(([label, sprite]) => ({
    width: skin.lazerMods
      ? (67.5 * (sprite?.width ?? 80)) / (sprite?.height ?? 80)
      : 94,
    opacity:
      (label === "FL" && settings.fullFlashlightView) ||
      (["DT", "NC", "HT", "DC"].includes(label) && settings.originalSpeed)
        ? 0.4
        : 1,
    sprite:
      sprite?.image ||
      texture(94, 94, (ctx) => {
        ctx.fillStyle = "#252525";
        ctx.fillRect(0, 0, 94, 94);
        drawLabel(ctx, label, 47, 35, 20, { align: "center" });
      }),
  }));
  const gameplayMods = (time, bottom) => {
    let right = skin.lazerMods ? 1920 - lazerHudMargin * lazerScreenUnit : 1900;
    const y = skin.lazerMods ? lazerModTop(bottom) : 164;
    const height = skin.lazerMods ? 67.5 : 94;
    const gap = skin.lazerMods
      ? lazerModGap(time, model.map.first, model.effects.rate) * lazerScreenUnit
      : 5;
    const start = skin.lazerMods ? mods.length - 1 : 0;
    const step = skin.lazerMods ? -1 : 1;
    for (let i = start; i >= 0 && i < mods.length; i += step) {
      const { sprite, width, opacity } = mods[i];
      image(sprite, right - width, y, width, height, opacity);
      right -= width + gap;
    }
  };
  let result;
  if (settings.resultFrames ?? settings.totalFrames > settings.gameplayFrames) {
    if (model.scoringMode === "lazer") {
      const height = settings.height || 1080;
      const canvas = texture(Math.round((height * 16) / 9), height, () => {});
      const score = snapshot.result.score || replayScore(model.replay, "lazer");
      const paint = createLazerResults(
        canvas,
        model,
        score,
        skin,
        height / 1080,
      );
      result = (time) => {
        if (paint(time)) surface.releaseTexture?.(canvas);
        image(canvas, 0, 0, 1920, 1080);
      };
    } else result = resultScreen(snapshot, numbers, image, bar);
  }
  const { stage } = renderer;
  const lifeX = stage.end / scale + 2;
  const upsideDown = stage.upsideDown;
  const lifeBackground = skin.art.get("scorebar-bg");

  function life(sprite, left, proportion) {
    if (!sprite?.image || proportion <= 0) return;
    const w = sprite.width * proportion;
    const h = sprite.height;
    const cx = left + h / 2;
    const cy = upsideDown ? w / 2 : 1080 - w / 2;
    image(sprite.image, cx - w / 2, cy - h / 2, w, h, 1, upsideDown, {
      rotation: upsideDown ? Math.PI / 2 : -Math.PI / 2,
      region: { width: sprite.image.width * proportion },
    });
  }

  return {
    gameplay(time, state) {
      if (renderer.lazerHud) {
        renderer.lazerHud(renderer, time, state);
        if (!skin.lazerHud?.some(({ kind }) => kind === "mods"))
          gameplayMods(time, renderer.lazerHud.topRightBottom);
        return;
      }
      const live = model.effects.numbersAt(time);
      const score = numbers(String(live.score).padStart(8, "0"), {
        fixed: true,
        overlap: profile === "lazer" ? 0 : undefined,
      });
      numbersAt(score, 1909 - score.width * 1.25, 0, 1.25);
      const acc = numbers(formatAccuracy(live.accuracy, model.scoringMode));
      const accX = 1909 - Math.max(125, acc.width * 0.78);
      const rowY = Math.max(62, score.height * 1.25);
      const rowHeight = Math.max(46, acc.height * 0.78);
      numbersAt(acc, accX, rowY + (rowHeight - acc.height * 0.78) / 2, 0.78);
      const progress = Math.round(
        120 *
          Math.max(
            0,
            Math.min(
              1,
              (time - model.map.first) /
                Math.max(1, model.map.last - model.map.first),
            ),
          ),
      );
      let ring = rings.get(progress);
      if (!ring) {
        ring = texture(60, 60, (ctx) => {
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#f5f5f5";
          ctx.shadowColor = "#fffc";
          ctx.shadowBlur = 5;
          ctx.beginPath();
          ctx.arc(30, 30, 22, 0, Math.PI * 2);
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.fillStyle = "#fff";
          ctx.beginPath();
          ctx.arc(30, 30, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff7a";
          ctx.beginPath();
          ctx.moveTo(30, 30);
          ctx.arc(
            30,
            30,
            21,
            -Math.PI / 2,
            (progress / 120) * Math.PI * 2 - Math.PI / 2,
          );
          ctx.closePath();
          ctx.fill();
        });
        rings.set(progress, ring);
      }
      image(ring, accX - 29 - 53, rowY + (rowHeight - 60) / 2, 60, 60);
      gameplayMods(time, (rowY + rowHeight) / lazerScreenUnit);

      if (lifeBackground) life(lifeBackground, lifeX, 1);
      else bar(lifeX, upsideDown ? 0 : 405, 35, 675, "#222d42");
      const health = Math.max(0, Math.min(1, state.health));
      if (skin.health.length) {
        const frame = Math.floor(
          (Math.max(0, time) * skin.healthFrameRate) / 1000,
        );
        life(skin.health[frame % skin.health.length], lifeX + 14, health);
      } else {
        const height = 634 * health;
        bar(lifeX + 14, upsideDown ? 12 : 1068 - height, 10, height, "#fff");
      }
      plotHitErrorMeter(
        612,
        58,
        model.hitWindows,
        model.simulation.hits,
        state.hitIndex,
        time,
        model.effects.rate,
        model.hitErrorArrowAt(time),
        (x, y, w, h, ...options) => bar(x + 654, y + 1022, w, h, ...options),
        (x) => image(arrow, x + 639, 1030, 30, 14),
      );
    },
    results(black = 0, elapsed = 0) {
      surface.begin();
      result(elapsed);
      if (black > 0) bar(0, 0, 1920, 1080, "#000", black);
      surface.end();
    },
  };
}
