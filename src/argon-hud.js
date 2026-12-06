// HUD drawing based on osu!lazer's Argon counters and health display.
import { upperBound } from "./format.js";
import { roundedRect } from "./graphics.js";
import { bitmapText } from "./lazer-hud-assets.js";
import { clamp01 } from "./replay-effects.js";

const pictureSize = 30;
const step = 28;
const labelHeight = 12;
const colour = "#99ddff";
const easeOut = (t, exponent) => 1 - (1 - clamp01(t)) ** exponent;
const mix = (from, to, progress) => from + (to - from) * progress;

export function argonCounter(fonts, type, value, options) {
  const images = fonts.argon;
  if (!images?.every(Boolean)) return null;
  const title =
    options.show_label === false
      ? ""
      : {
          score: "SCORE",
          accuracy: "ACCURACY",
          combo: "COMBO",
          pp: "PP",
          ur: "UR",
        }[type];
  const wireframe = Number.isFinite(options.wireframe_opacity)
    ? clamp01(options.wireframe_opacity)
    : 0.25;
  const characters = new Map([
    ...images.slice(0, 10).map((image, i) => [String(i), image]),
    ["#", images[10]],
    [".", images[11]],
    ["%", images[12]],
    ["x", images[13]],
  ]);
  const sizeOf = (char) => characters.get(char).width / 8;
  const layout = (text, dim) => {
    let offset = 0;
    const glyphs = Array.from(text, (char) => {
      const entry = { image: characters.get(char), offset };
      offset += sizeOf(char) - 2;
      return entry;
    });
    return { glyphs, width: text ? offset + 2 : 0, dim };
  };
  const drawRun = (ctx, run, x, y, scale = 1) => {
    ctx.globalAlpha = run.dim ? wireframe : 1;
    for (const { image, offset } of run.glyphs)
      ctx.drawImage(
        image,
        x + offset * scale,
        y,
        (image.width / 8) * scale,
        (image.height / 8) * scale,
      );
    ctx.globalAlpha = 1;
  };
  const accuracy = type === "accuracy";
  const [whole, fraction] = accuracy
    ? value.replace("%", "").split(".")
    : [value];
  const digits = Math.max(
    { score: 8, accuracy: 3, pp: 3, ur: 3 }[type] || 1,
    whole.length,
  );
  const background = layout("#".repeat(digits), true);
  const number = layout(whole, false);
  const decimals = accuracy && layout(`.${fraction}`, false);
  const fractionBackground = accuracy && layout(".##", true);
  const percent = accuracy && layout("%", false);
  const width =
    background.width + (accuracy ? 1 + decimals.width / 2 + percent.width : 0);
  const height = pictureSize + (title ? labelHeight : 0);
  return {
    width,
    height,
    draw(ctx) {
      if (title) bitmapText(fonts.label, title, 12)?.draw(ctx, 2.5, 0, colour);
      const y = title ? labelHeight : 0;
      drawRun(ctx, background, 0, y);
      drawRun(ctx, number, background.width - number.width, y);
      if (accuracy) {
        const x = background.width + 1;
        drawRun(ctx, fractionBackground, x, y + 2, 0.5);
        drawRun(ctx, decimals, x, y + 2, 0.5);
        drawRun(ctx, percent, x + decimals.width / 2, y);
      }
    },
  };
}

export function prepareArgonKeys(
  inputs,
  rate,
  { start = -Infinity, stop = Infinity, breaks = [] } = {},
) {
  const pauses = breaks.filter(({ start, end }) => end - start >= 650);
  return inputs.map((input) => {
    const points = [];
    const sample = (
      { down, time: start, offset, alpha, label, count },
      time,
    ) => {
      const age = (time - start) / rate;
      return down
        ? {
            count,
            offset: 4 * easeOut((age - 10) / 60, 5),
            alpha: mix(alpha, 1, easeOut(age / 10, 5)),
            label: mix(label, 1, easeOut(age / 10, 5)),
          }
        : {
            count,
            offset: mix(offset, 0, easeOut(age / 250, 4)),
            alpha: mix(alpha, 0.5, easeOut(age / 250, 4)),
            label: mix(label, 0, easeOut(age / 200, 4)),
          };
    };
    const idle = { count: 0, offset: 0, alpha: 0.5, label: 0 };
    for (const edge of input) {
      const previous = points[points.length - 1];
      const pose = previous ? sample(previous, edge.time) : idle;
      const pause =
        pauses[upperBound(pauses, edge.time, ({ start }) => start) - 1];
      const counting =
        edge.time >= start &&
        edge.time <= stop &&
        !(pause && edge.time <= pause.end - 325);
      points.push({
        ...pose,
        ...edge,
        count: pose.count + Number(edge.down && counting),
      });
    }
    return (time) => {
      const point = points[upperBound(points, time, (point) => point.time) - 1];
      return point ? sample(point, time) : idle;
    };
  });
}

export function drawArgonKeys(ctx, poses, font) {
  for (const [i, pose] of poses.entries()) {
    const x = i * 54.5;
    const label = `B${i + 1}`;
    const count = String(pose.count).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    ctx.fillStyle = "#fff";
    ctx.globalAlpha = pose.alpha;
    roundedRect(ctx, x, pose.offset, 52.5, 4.5, 2.25);
    ctx.fill();
    ctx.globalAlpha = 1;
    const channel = (start) => Math.round(mix(start, 255, pose.label));
    const tint = `rgb(${channel(153)},${channel(221)},255)`;
    bitmapText(font, label, 15)?.draw(ctx, x, 8.5, tint);
    bitmapText(font, count, 21)?.draw(ctx, x, 24, "#fff");
  }
}

export function prepareArgonCombo(events, rate) {
  const points = [];
  const idle = { count: 0, scale: 1, red: 0 };
  const sample = (point, time) => {
    const age = (time - point.time) / rate;
    return {
      count: Math.round(mix(point.from, point.count, easeOut(age / 250, 2))),
      scale: mix(point.scale, 1, easeOut(age / point.duration, 5)),
      red: point.red * (1 - easeOut(age / 2000, 5)),
    };
  };
  let target = 0;
  for (const { time, combo } of events) {
    if (combo === target) continue;
    const previous = points[points.length - 1];
    const pose = previous ? sample(previous, time) : idle;
    const miss = target > 1 && combo === 0;
    points.push({
      time,
      from: pose.count,
      count: combo,
      scale: Math.max(
        0.6,
        Math.min(1.4, pose.scale * (combo > target ? 1.1 : 0.8)),
      ),
      duration: miss ? 2000 : 500,
      red: miss ? 1 : pose.red,
    });
    target = combo;
  }
  return (time) => {
    const point = points[upperBound(points, time, (point) => point.time) - 1];
    return point ? sample(point, time) : idle;
  };
}

export function drawArgonHealth(
  ctx,
  width,
  height,
  health,
  flash = 0,
  damage = 0,
) {
  const finishY = Math.max(10, height - 10);
  const startX = Math.max(10, width - 80);
  const finishX = Math.max(startX, width - 50);
  const angle = Math.atan2(finishY - 10, finishX - startX);
  const round = Math.min(
    10,
    startX - 10,
    Math.hypot(finishX - startX, finishY - 10) / 2,
  );
  const radius = angle ? round / Math.tan(angle / 2) : 0;
  const nodes = [[10, 10]];
  const addArc = (x, y, from, to) => {
    for (let i = 0; i <= 8; i++) {
      const theta = mix(from, to, i / 8);
      nodes.push([x + radius * Math.cos(theta), y + radius * Math.sin(theta)]);
    }
  };
  addArc(startX - round, 10 + radius, -Math.PI / 2, angle - Math.PI / 2);
  addArc(finishX + round, finishY - radius, angle + Math.PI / 2, Math.PI / 2);
  nodes.push([width - 10, finishY]);
  const stroke = (vertices, colour, size) => {
    ctx.beginPath();
    ctx.moveTo(...vertices[0]);
    for (const point of vertices.slice(1)) ctx.lineTo(...point);
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.lineWidth = size;
    ctx.strokeStyle = colour;
    ctx.stroke();
  };
  stroke(nodes, "#fffc", 20);
  stroke(nodes, "#5a5b60", 17.5);
  stroke(nodes, "#19191c", 11.5);
  const positions = nodes
    .slice(1)
    .map(([x, y], i) => Math.hypot(x - nodes[i][0], y - nodes[i][1]));
  const total = positions.reduce((sum, length) => sum + length, 0);
  function section(from, to) {
    const start = total * clamp01(from);
    const end = total * clamp01(to);
    const vertices = [];
    let cursor = 0;
    for (const [i, distance] of positions.entries()) {
      if (cursor >= end) break;
      if (distance && cursor + distance > start) {
        for (const part of [
          Math.max(start, cursor),
          Math.min(end, cursor + distance),
        ]) {
          vertices.push(
            nodes[i].map((v, axis) =>
              mix(v, nodes[i + 1][axis], (part - cursor) / distance),
            ),
          );
        }
      }
      cursor += distance;
    }
    return vertices;
  }
  if (damage > 0) {
    const tail = section(health, health + damage);
    if (tail.length > 1) {
      ctx.shadowColor = "#fd0000";
      ctx.shadowBlur = 16;
      stroke(tail, "#ff7070", 7);
      ctx.shadowBlur = 0;
    }
  }
  const lit = section(0, health);
  if (lit.length > 1) {
    ctx.shadowColor = `rgb(${Math.round(mix(126, 255, flash))},${Math.round(mix(215, 255, flash))},253)`;
    ctx.shadowBlur = 11 + flash * 9;
    stroke(lit, "#e8faff", 7);
    ctx.shadowBlur = 0;
    stroke(lit, "#fff", 4.5);
  }
}

export function drawArgonWedge(ctx, width, height) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, "#173f5000");
  gradient.addColorStop(1, "#31667ddd");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.lineTo(width - 60, height - 15);
  ctx.quadraticCurveTo(width - 70, height, width - 88, height);
  ctx.lineTo(0, height);
  ctx.fill();
  ctx.fillStyle = "#fff";
  roundedRect(ctx, 0, 12, 45, 2.5, 1.25);
  ctx.fill();
}
