// osu!lazer's default mania components as configured by TrianglesSkin.
import { roundedRect, texture } from "./graphics.js";
import { clamp01 } from "./replay-effects.js";

const unit = 480 / 768;
const art = new WeakMap();
const rgb = (colour, alpha = 1) => `rgba(${colour.join(",")},${alpha})`;
const ease = (progress) => 1 - (1 - clamp01(progress)) ** 5;

export function trianglesStage(stage, viewportWidth) {
  const count = stage.columns.length;
  const special = count > 1 && count % 2 ? (count - 1) / 2 : -1;
  const fullWidth = count * 80 - (special >= 0 ? 10 : 0);
  const scale = Math.min(unit, (viewportWidth - 20) / fullWidth);
  const start = (viewportWidth - fullWidth * scale) / 2;
  let left = start;
  const columns = stage.columns.map((column, index) => {
    const edge = Math.min(index, count - index - 1);
    const accent =
      index === special ? [0, 48, 63] : edge % 2 ? [6, 84, 0] : [94, 0, 57];
    const width = (index === special ? 70 : 80) * scale;
    const lane = { ...column, left, width, accent };
    left += width;
    return lane;
  });
  return {
    ...stage,
    triangles: true,
    start,
    end: left,
    columns,
    hit: 480 - 110 * unit,
    lineWidth: unit,
    barline: "#fff4",
    bottom: [],
    hint: null,
    stageLight: [],
    lightN: [],
    lightL: [],
    judgements: new Map(),
  };
}

function artwork(column) {
  if (art.has(column)) return art.get(column);
  const { accent } = column;
  const pulse = texture(2, 256, (ctx) => {
    const fade = ctx.createLinearGradient(0, 0, 0, 256);
    fade.addColorStop(0, rgb(accent, 0));
    fade.addColorStop(1, rgb(accent, 0.6));
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 2, 256);
  });
  const fadeToBlack = texture(2, 64, (ctx) => {
    const fade = ctx.createLinearGradient(0, 0, 0, 64);
    fade.addColorStop(0, "#0000");
    fade.addColorStop(1, "#0008");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 2, 64);
  });
  const icon = texture(40, 40, (ctx) => {
    ctx.shadowColor = rgb(accent, 0.7);
    ctx.shadowBlur = 8;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    roundedRect(ctx, 11, 11, 18, 18, 5);
    ctx.stroke();
  });
  const note = texture(160, 24, (ctx) => {
    roundedRect(ctx, 0, 0, 160, 24, 9);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = rgb(accent, 0.1);
    ctx.fillRect(0, 12, 160, 12);
  });
  const sprites = { pulse, fadeToBlack, note, icon };
  art.set(column, sprites);
  return sprites;
}

export function drawTrianglesLane(renderer, stage, column, held, age) {
  const { left, width, accent } = column;
  const flip = stage.upsideDown;
  const keyTop = flip ? 0 : stage.hit;
  const { pulse, fadeToBlack, icon } = artwork(column);
  const light = held
    ? age < 50
      ? ease(age / 50)
      : 1 - 0.5 * ease((age - 50) / 250)
    : 0.5 * (1 - ease(age / 250));
  const scale = held
    ? age < 50
      ? 1 + 0.4 * ease(age / 50)
      : 1.4 - 0.1 * ease((age - 50) / 250)
    : 1 + 0.3 * (1 - ease(age / 125));
  renderer.rect(
    left,
    0,
    width,
    480,
    rgb(accent.map((value) => Math.round(value / 6))),
  );
  renderer.surface.draw(
    pulse,
    left,
    flip ? 0 : 240,
    width,
    240,
    light,
    true,
    flip,
  );
  renderer.surface.draw(
    fadeToBlack,
    left,
    keyTop,
    width,
    110 * unit,
    1,
    false,
    flip,
  );
  const iconSize = 20 * unit * scale;
  const iconY = flip ? (110 - 20) * unit : stage.hit + 20 * unit;
  renderer.surface.draw(
    icon,
    left + (width - iconSize) / 2,
    iconY - iconSize / 2,
    iconSize,
    iconSize,
  );
}

export function drawTrianglesNote(
  renderer,
  stage,
  column,
  start,
  end,
  hold,
  held,
) {
  const flip = stage.upsideDown;
  const head = flip ? 480 - start : start;
  const tail = flip ? 480 - end : end;
  const { left, width, accent } = column;
  const height = 12 * unit;
  const { note } = artwork(column);
  if (hold) {
    renderer.rect(
      left,
      Math.min(head, tail),
      width,
      Math.abs(head - tail),
      rgb(accent),
      held ? 0.85 : 0.6,
    );
    renderer.surface.draw(
      note,
      left,
      tail - height / 2,
      width,
      height,
      1,
      false,
      flip,
    );
  }
  renderer.surface.draw(
    note,
    left,
    head - height / 2,
    width,
    height,
    1,
    false,
    flip,
  );
}
