import { upperBound } from "./format.js";
import { roundedRect } from "./graphics.js";

const colors = ["#32bce7", "#57e313", "#daae46"];
const history = 4200;

export function prepareHitErrorArrow(hits, maxError, rate, lazer = false) {
  const duration = 800 * rate;
  const weight = lazer ? 0.1 : 0.2;
  const transitions = [];
  const position = ({ time: start, from, target }, time) => {
    const remaining = 1 - Math.min(1, (time - start) / duration);
    return target + (from - target) * remaining ** (lazer ? 5 : 2);
  };
  // A new hit retargets the arrow from its current position.
  for (const { time, result, error } of hits) {
    if (result === 0 || !Number.isFinite(error)) continue;
    const previous = transitions[transitions.length - 1];
    const offset = Math.max(-maxError, Math.min(maxError, error));
    transitions.push({
      time,
      from: previous ? position(previous, time) : 0,
      target: (previous ? previous.target : 0) * (1 - weight) + offset * weight,
    });
  }
  return (time) => {
    const index = upperBound(transitions, time, (point) => point.time) - 1;
    return index < 0 ? null : position(transitions[index], time);
  };
}

export function plotHitErrorMeter(
  width,
  height,
  windows,
  hits,
  index,
  time,
  rate,
  arrowOffset,
  bar,
  arrow,
) {
  const center = width / 2;
  const [, great, , ok, meh] = windows;
  const pixelsPerMillisecond = (2.41 * width) / (612 * rate);
  const bands = [great, ok, meh];
  for (let slot = 2; slot >= 0; slot--) {
    const radius = Math.min(center, bands[slot] * pixelsPerMillisecond);
    bar(
      Math.round(center - radius),
      22,
      Math.round(radius * 2),
      14,
      colors[slot],
      1,
      false,
    );
  }
  bar(center - 3.5, 0, 7, height, "#fff", 1, false);

  const oldest = time - history * rate;
  let first = index;
  while (first > 0 && hits[first - 1].time >= oldest) first--;
  for (let i = first; i < index; i++) {
    const hit = hits[i];
    if (hit.result === 0 || !Number.isFinite(hit.error)) continue;
    const absolute = Math.abs(hit.error);
    if (absolute > meh) continue;
    const age = (time - hit.time) / rate;
    const position = center + hit.error * pixelsPerMillisecond;
    bar(
      Math.round(position) - 2,
      0,
      4,
      height,
      colors[absolute <= great ? 0 : absolute <= ok ? 1 : 2],
      0.8 * (1 - age / history),
      true,
    );
  }
  if (arrowOffset !== null) arrow(center + arrowOffset * pixelsPerMillisecond);
}

export function drawHitErrorMeter(
  ctx,
  windows,
  hits,
  index,
  time,
  rate,
  arrowOffset,
) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  plotHitErrorMeter(
    width,
    height,
    windows,
    hits,
    index,
    time,
    rate,
    arrowOffset,
    (x, y, w, h, color, opacity, additive) => {
      ctx.globalCompositeOperation = additive ? "lighter" : "source-over";
      ctx.globalAlpha = opacity;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    },
    (cursor) => {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#f2f8fb";
      ctx.beginPath();
      ctx.moveTo(cursor - 15, 8);
      ctx.lineTo(cursor + 15, 8);
      ctx.lineTo(cursor, 22);
      ctx.fill();
    },
  );
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
}

const legacyUnit = 1.6;
const legacyHitColours = [
  "#99eeff",
  "#66ccff",
  "#b3d944",
  "#88b300",
  "#ffcc22",
];

export function legacyLazerMeterSize(windows) {
  return {
    width: Math.max(1, windows[4]) * legacyUnit,
    height: 12 * legacyUnit,
  };
}

export function drawLegacyLazerHitErrorMeter(
  ctx,
  width,
  height,
  windows,
  hits,
  index,
  time,
  rate,
  arrowOffset,
  lineWidth,
) {
  const center = width / 2;
  const maximum = Math.max(1, windows[4]);
  const thickness = 3 * legacyUnit;
  const at = (offset) =>
    center + Math.max(-1, Math.min(1, offset / maximum)) * center;
  ctx.fillStyle = "#0009";
  ctx.fillRect(0, 0, width, height);
  for (let slot = 4; slot >= 0; slot--) {
    const band = (width * windows[slot]) / maximum;
    ctx.fillStyle = legacyHitColours[slot];
    ctx.fillRect((width - band) / 2, (height - thickness) / 2, band, thickness);
  }
  ctx.fillStyle = "#fff";
  ctx.fillRect(center - 0.75 * legacyUnit, 0, 1.5 * legacyUnit, height);
  ctx.globalCompositeOperation = "lighter";
  const oldest = time - 10000 * rate;
  for (let i = index - 1; i >= 0 && hits[i].time >= oldest; i--) {
    const { result, error, time: hitTime } = hits[i];
    const slot = [320, 300, 200, 100, 50].indexOf(result);
    if (slot < 0 || !Number.isFinite(error)) continue;
    ctx.fillStyle = legacyHitColours[slot];
    ctx.globalAlpha = 0.4 * (1 - (time - hitTime) / (10000 * rate));
    ctx.fillRect(at(error) - lineWidth / 2, 0, lineWidth, height);
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  const cursor = at(arrowOffset ?? 0);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(cursor - 5.1, 0);
  ctx.lineTo(cursor + 5.1, 0);
  ctx.lineTo(cursor, 4.8);
  ctx.closePath();
  ctx.fill();
}

export function drawLazerHitErrorMeter(
  ctx,
  windows,
  hits,
  index,
  time,
  rate,
  arrowOffset,
  settings,
  colours,
  icons,
  rotation = 0,
  flipX = false,
  flipY = false,
) {
  const { width, height } = ctx.canvas;
  const axis = width / 2 + 2;
  const inset = 16;
  const center = height / 2;
  const radius = Math.max(1, center - inset);
  const maxWindow = Math.max(1, windows[4]);
  const meterResults = [320, 300, 200, 100, 50];
  const y = (offset) =>
    center + radius * Math.max(-1, Math.min(1, offset / maxWindow));
  if (settings.colour_bar_visibility !== false) {
    for (let band = 4; band >= 0; band--) {
      const start = y(-windows[band]);
      if (band === 4) {
        const gradient = ctx.createLinearGradient(
          0,
          start,
          0,
          2 * center - start,
        );
        gradient.addColorStop(0, `${colours[band]}00`);
        gradient.addColorStop(0.1, colours[band]);
        gradient.addColorStop(0.9, colours[band]);
        gradient.addColorStop(1, `${colours[band]}00`);
        ctx.fillStyle = gradient;
      } else ctx.fillStyle = colours[band];
      ctx.fillRect(axis - 1, start, 2, (center - start) * 2);
    }
  }

  const thickness = Math.max(
    1,
    Math.min(8, Number(settings.judgement_line_thickness) || 4),
  );
  ctx.globalCompositeOperation = "lighter";
  let remaining = 50;
  for (let i = index - 1; i >= 0 && remaining > 0; i--) {
    const { time: hitTime, result, error } = hits[i];
    const age = (time - hitTime) / rate;
    if (age > 5100) break;
    const colour = colours[meterResults.indexOf(result)];
    if (!colour || !Number.isFinite(error)) continue;
    remaining--;
    const fade = Math.max(0, (age - 100) / 5000);
    const extend = 1 - Math.max(0, 1 - age / 100) ** 5;
    const length = 14 * (age < 100 ? extend : 1 - fade ** 5);
    if (length <= 0) continue;
    const top = y(error) - thickness / 2;
    ctx.fillStyle = colour;
    ctx.globalAlpha = 0.6 * (age < 100 ? extend : 1 - fade);
    roundedRect(ctx, axis - length / 2, top, length, thickness, thickness / 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;

  ctx.fillStyle = colours[0];
  if (settings.centre_marker_style === 2) {
    ctx.fillRect(axis - 7, center - 1, 14, 2);
  } else if (settings.centre_marker_style !== 0) {
    ctx.beginPath();
    ctx.arc(axis, center, 3, 0, 2 * Math.PI);
    ctx.fill();
  }
  if (settings.show_moving_average !== false) {
    const cursor = y(arrowOffset ?? 0);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(axis - 12, cursor - 3);
    ctx.lineTo(axis - 9, cursor);
    ctx.lineTo(axis - 12, cursor + 3);
    ctx.stroke();
  }
  const labels = settings.label_style ?? 1;
  if (labels) {
    for (const [i, location] of [inset - 10, height - inset + 10].entries()) {
      ctx.save();
      ctx.translate(axis, location);
      ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      ctx.rotate(-rotation);
      if (labels === 1 && icons?.[i]) ctx.drawImage(icons[i], -7, -7, 14, 14);
      else if (labels === 2) {
        ctx.fillStyle = "#fff";
        ctx.font = "10px system-ui";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(i ? "Late" : "Early", 0, 0);
      }
      ctx.restore();
    }
  }
}
