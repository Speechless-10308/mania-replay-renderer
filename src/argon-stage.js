// Mania stage geometry and palette adapted from osu!lazer (ppy Pty Ltd, MIT).
import { roundedRect, texture } from "./graphics.js";
import { bitmapText } from "./lazer-hud-assets.js";
import { clamp01 } from "./replay-effects.js";

const palette = {
  Y: [255, 197, 40],
  O: [252, 109, 1],
  P: [213, 35, 90],
  V: [203, 60, 236],
  C: [72, 198, 255],
  G: [100, 192, 92],
  S: [169, 106, 255],
};
const layouts = [
  "",
  "Y",
  "GC",
  "GSC",
  "YOPV",
  "POYGC",
  "POGCOP",
  "POPSPOP",
  "VPOGCOPV",
  "VPOYSYOPV",
  "VPOYGCYOPV",
];
const unit = 480 / 768;
const corner = 3.4;
const padding = 30 * unit;
const noteHeight = 42 * unit;
const hit = 480 - (30 + 110) * unit;
const keyArea = (110 + 2 * corner) * unit;
const spriteCache = new WeakMap();
const judgementArt = new WeakMap();
const judgements = {
  320: ["PERFECT", [138, 234, 255, 255]],
  300: ["GREAT", [85, 204, 255, 255]],
  200: ["GOOD", [180, 221, 34, 255]],
  100: ["OK", [136, 179, 0, 255]],
  50: ["MEH", [255, 204, 0, 255]],
  0: ["MISS", [255, 26, 64, 255]],
};
const ring = () =>
  texture(28, 28, (ctx) => {
    ctx.beginPath();
    ctx.arc(14, 14, 10, 0, 2 * Math.PI);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 7;
    ctx.stroke();
  });
let ringSprite;

const rgb = ([r, g, b], alpha = 1) => `rgba(${r},${g},${b},${alpha})`;
const shade = (colour, factor) =>
  colour.map((channel) => Math.round(channel * factor));
const lighten = (colour, amount) =>
  colour.map((channel) => Math.round(channel + (255 - channel) * amount));
const outQuint = (t) => 1 - (1 - clamp01(t)) ** 5;

export function argonStage(stage, viewportWidth, pro) {
  const count = stage.columns.length;
  const special = count % 2 === 1 && count > 1 ? (count - 1) / 2 : -1;
  const nominalWidth = 60 * (count + Number(special !== -1)) + 2 * (count - 1);
  const scale = Math.min(unit, (viewportWidth - 20) / nominalWidth);
  const start = (viewportWidth - nominalWidth * scale) / 2;
  let left = start;
  const columns = stage.columns.map((column, i) => {
    const width = (i === special ? 120 : 60) * scale;
    const colour =
      palette[layouts[count]?.[i] || (i === special ? "S" : "YOPVCG"[i % 6])];
    const lane = { ...column, left, width, accent: colour };
    left += width + 2 * scale;
    return lane;
  });
  return {
    ...stage,
    argon: true,
    pro,
    start,
    end: viewportWidth - start,
    top: padding,
    bottom: [],
    columns,
    hit,
    lineWidth: 0.8,
    barline: "#fff4",
    hint: null,
    judgements: new Map(),
    stageLight: [],
    keysUnderNotes: true,
  };
}

function laneSprites(column) {
  if (spriteCache.has(column)) return spriteCache.get(column);
  const colour = column.accent;
  const width = column.width / unit;
  const sprite = (w, h, paint) =>
    texture(Math.ceil(w * 2), Math.ceil(h * 2), (ctx) => {
      ctx.scale(2, 2);
      paint(ctx, w, h);
    });
  const fill = (ctx, x, y, w, h, r, colour) => {
    roundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = colour;
    ctx.fill();
  };
  const backdrop = sprite(width, 30, (ctx, w, h) =>
    fill(ctx, 0, 0, w, h, corner, rgb(shade(colour, 0.2))),
  );
  const shadeAtKey = sprite(width, 180, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, rgb(colour, 0));
    gradient.addColorStop(1, rgb(colour, 0.6));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
  const key = sprite(width, keyArea / unit, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, rgb(lighten(colour, 0.7), 0.75));
    gradient.addColorStop(1, rgb(colour, 0.38));
    fill(ctx, 0, 0, w, h, corner, gradient);
  });
  const receptor = sprite(width, 34.44, (ctx, w, h) =>
    fill(ctx, 0, 0, w, h, corner, "#ffffff4d"),
  );
  const line = sprite(width, 6.8, (ctx, w, h) =>
    fill(ctx, 0, 0, w, h, corner, "#c4c4c4"),
  );
  const icons = sprite(width, 110, (ctx, w) => {
    roundedRect(ctx, w / 2 - 9, 19, 18, 10, 5);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const [x, y] of [
      [0, 82],
      [-7, 90.4],
      [7, 90.4],
    ]) {
      ctx.beginPath();
      ctx.arc(w / 2 + x, y, 3.7, 0, Math.PI * 2);
      ctx.fillStyle = rgb(colour);
      ctx.fill();
    }
  });
  const iconGlow = sprite(width + 80, 90, (ctx, w) => {
    ctx.shadowColor = rgb(colour);
    ctx.shadowBlur = 38;
    for (const [x, y] of [
      [0, 40],
      [-7, 48.4],
      [7, 48.4],
    ]) {
      ctx.beginPath();
      ctx.arc(w / 2 + x, y, 3.7, 0, Math.PI * 2);
      ctx.fillStyle = rgb(lighten(colour, 0.78));
      ctx.fill();
    }
  });
  const head = (kind) =>
    sprite(width, 42, (ctx, w, h) => {
      const face = kind === "tail" ? shade(colour, 0.64) : colour;
      const fade = ctx.createLinearGradient(0, h * 0.18, 0, h);
      fade.addColorStop(0, rgb(lighten(face, 0.1)));
      fade.addColorStop(1, rgb(face));
      fill(ctx, 0, h * 0.18, w, h * 0.82, corner, fade);
      if (kind !== "tail") {
        fill(ctx, 0, h - 6.8, w, 6.8, corner, "#fff");
        if (kind === "hold") fill(ctx, w / 2 - 10, 20, 20, 5, 2.5, "#fff");
        else {
          ctx.beginPath();
          ctx.moveTo(w / 2 - 8, 21);
          ctx.lineTo(w / 2, 26);
          ctx.lineTo(w / 2 + 8, 21);
          ctx.lineJoin = ctx.lineCap = "round";
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = "#fff";
          ctx.stroke();
        }
      }
    });
  const flash = sprite(width + 120, 160, (ctx, w) => {
    ctx.shadowColor = rgb(colour);
    ctx.shadowBlur = 64;
    fill(ctx, 60, 63, w - 120, 34.44, corner, rgb(lighten(colour, 0.8)));
  });
  const sprites = {
    backdrop,
    shadeAtKey,
    key,
    receptor,
    line,
    icons,
    iconGlow,
    flash,
    tap: head("tap"),
    hold: head("hold"),
    tail: head("tail"),
  };
  spriteCache.set(column, sprites);
  return sprites;
}

function placeFromHit(
  renderer,
  column,
  image,
  offset,
  width,
  height,
  opacity = 1,
  additive = false,
  mirror = true,
) {
  const { stage } = renderer;
  const x = column.left + (column.width - width) / 2;
  const top = stage.hit + offset;
  const y = stage.upsideDown ? 480 - top - height : top;
  renderer.surface.draw(
    image,
    x,
    y,
    width,
    height,
    opacity,
    additive,
    mirror && stage.upsideDown,
  );
}

export function drawArgonLane(renderer, column, held, age) {
  const art = laneSprites(column);
  const { stage, surface } = renderer;
  const cap = 7 * unit;
  const bottom = 480 - padding;
  const glow = held
    ? 0.5 + 0.5 * outQuint(age / 50) * (1 - outQuint((age - 50) / 250))
    : 0.7 * (1 - outQuint(age / 250));
  const keyAlpha = held
    ? outQuint(age / 70) * (1 - 0.2 * clamp01((age - 70) / 500))
    : 0.7 * (1 - outQuint(age / 800));
  const keyStart = bottom - keyArea - stage.hit;
  surface.draw(
    art.backdrop,
    column.left,
    padding,
    column.width,
    cap,
    1,
    false,
    false,
    { region: { height: art.backdrop.height / 3 } },
  );
  renderer.rect(
    column.left,
    padding + cap,
    column.width,
    bottom - padding - 2 * cap,
    rgb(shade(column.accent, 0.2)),
  );
  surface.draw(
    art.backdrop,
    column.left,
    bottom - cap,
    column.width,
    cap,
    1,
    false,
    false,
    {
      region: {
        start: (art.backdrop.height * 2) / 3,
        height: art.backdrop.height / 3,
      },
    },
  );
  if (glow)
    placeFromHit(
      renderer,
      column,
      art.shadeAtKey,
      -180 * unit,
      column.width,
      180 * unit,
      glow,
      true,
    );
  if (keyAlpha)
    placeFromHit(
      renderer,
      column,
      art.key,
      keyStart,
      column.width,
      keyArea,
      keyAlpha,
      true,
    );
  placeFromHit(
    renderer,
    column,
    art.receptor,
    -34.44 * unit,
    column.width,
    34.44 * unit,
  );
  placeFromHit(
    renderer,
    column,
    art.line,
    -6.8 * unit,
    column.width,
    6.8 * unit,
  );
  placeFromHit(renderer, column, art.icons, 0, column.width, 110 * unit);
  if (keyAlpha)
    placeFromHit(
      renderer,
      column,
      art.iconGlow,
      42 * unit,
      column.width + 80 * unit,
      90 * unit,
      keyAlpha,
      true,
    );
}

export function drawArgonNote(renderer, column, head, tail, isHold, held) {
  const art = laneSprites(column);
  const { stage, surface } = renderer;
  const draw = (image, position) => {
    const y = stage.upsideDown ? 480 - position : position - noteHeight;
    const top = Math.max(padding, y);
    const bottom = Math.min(480 - padding, y + noteHeight);
    if (top >= bottom) return;
    const scale = image.height / noteHeight;
    surface.draw(
      image,
      column.left,
      top,
      column.width,
      bottom - top,
      1,
      false,
      stage.upsideDown,
      {
        region: {
          start: (stage.upsideDown ? y + noteHeight - bottom : top - y) * scale,
          height: (bottom - top) * scale,
        },
      },
    );
  };
  if (isHold) {
    const y = (value) =>
      stage.upsideDown ? 480 - value + noteHeight / 2 : value - noteHeight / 2;
    const top = Math.max(padding, Math.min(y(head), y(tail)));
    const end = Math.min(480 - padding, Math.max(y(head), y(tail)));
    renderer.rect(
      column.left,
      top,
      column.width,
      end - top,
      held
        ? rgb(lighten(column.accent, 0.36))
        : rgb(shade(column.accent, 0.64)),
    );
    draw(art.tail, tail);
  }
  draw(isHold ? art.hold : art.tap, head);
}

export function drawArgonHit(renderer, column, age) {
  const { flash } = laneSprites(column);
  placeFromHit(
    renderer,
    column,
    flash,
    -(63 + 34.44) * unit,
    column.width + 120 * unit,
    160 * unit,
    (1 - age / 200) ** 2,
    true,
  );
}

export function drawArgonJudgement(renderer, centre, event, age, font) {
  if (age >= 800 || !font || (renderer.stage.pro && event.result >= 300))
    return;
  const [label, tint] = judgements[event.result];
  if (!judgementArt.has(font)) judgementArt.set(font, new Map());
  const art = judgementArt.get(font);
  if (!art.has(label)) {
    const text = bitmapText(font, label, 28, false, 10);
    if (!text) return;
    art.set(
      label,
      texture(Math.ceil(text.width * 2), 56, (ctx) => {
        ctx.scale(2, 2);
        text.draw(ctx, 0, 0, "#fff");
      }),
    );
  }
  const image = art.get(label);
  const { surface, stage } = renderer;
  const baseline = (30 + 180) * unit;
  const miss = event.result === 0;
  const y =
    (stage.upsideDown ? baseline : 480 - baseline) +
    (miss ? 100 * unit * (age / 800) ** 5 : 0);
  const scale = miss
    ? 1.6 - 0.6 * clamp01(age / 100) ** 2
    : 1 + 0.4 * outQuint(age / 1800);
  const w = (image.width / 2) * unit * scale;
  const h = (image.height / 2) * unit * scale;
  if (!miss) {
    ringSprite ||= ring();
    const count = event.result >= 300 ? 8 : event.result >= 100 ? 4 : 3;
    const distance = 52 * (count === 8 ? 1 : count === 4 ? 0.6 : 0.3) * unit;
    for (let i = 0; i < count; i++) {
      const hash =
        Math.imul((event.noteId || 0) + (i + 1) * 531, 2654435761) >>> 0;
      const angle = ((hash & 255) / 256) * 2 * Math.PI;
      const travel =
        distance *
        (0.5 + ((hash >>> 8) & 255) / 512) *
        (0.3 + 0.7 * outQuint(age / 600));
      const size = (i >= 4 ? 14 : 9) * unit;
      surface.draw(
        ringSprite,
        centre + Math.cos(angle) * travel - size / 2,
        y + Math.sin(angle) * travel - size / 2,
        size,
        size,
        (1 - age / 800) * (1 - outQuint(age / 1000)),
        true,
        false,
        { tint },
      );
    }
  }
  surface.draw(
    image,
    centre - w / 2,
    y - h / 2,
    w,
    h,
    1 - age / 800,
    true,
    false,
    {
      tint,
      rotation: miss ? ((2 * Math.PI) / 9) * (age / 800) ** 5 : 0,
    },
  );
}
