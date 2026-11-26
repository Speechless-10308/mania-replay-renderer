import { upperBound } from "./format.js";

const colors = ["#32bce7", "#57e313", "#daae46"];
const history = 4200;

export function prepareHitErrorArrow(hits, maxError, rate) {
  const duration = 800 * rate;
  const transitions = [];
  const position = ({ time: start, from, target }, time) => {
    const remaining = 1 - Math.min(1, (time - start) / duration);
    return target + (from - target) * remaining ** 2;
  };
  // A new hit retargets the arrow from its current position.
  for (const { time, result, error } of hits) {
    if (result === 0 || !Number.isFinite(error)) continue;
    const previous = transitions[transitions.length - 1];
    const offset = Math.max(-maxError, Math.min(maxError, error));
    transitions.push({
      time,
      from: previous ? position(previous, time) : 0,
      target: (previous ? previous.target : 0) * 0.8 + offset * 0.2,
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
