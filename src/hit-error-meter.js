const colors = ["#32bce7", "#57e313", "#daae46"];
const history = 4200;

export function plotHitErrorMeter(
  width,
  height,
  windows,
  hits,
  index,
  time,
  rate,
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

  const oldest = time - history * rate;
  let first = index;
  while (first > 0 && hits[first - 1].time >= oldest) first--;
  let mean = 0;
  let showArrow = false;
  for (let i = first; i < index; i++) {
    const hit = hits[i];
    if (hit.result === 0 || !Number.isFinite(hit.error)) continue;
    showArrow = true;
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
    mean = mean * 0.93 + hit.error * 0.07;
  }
  if (showArrow) arrow(center + mean * pixelsPerMillisecond);
}

export function drawHitErrorMeter(ctx, windows, hits, index, time, rate) {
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
