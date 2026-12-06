import { upperBound } from "./format.js";
import { clamp01 } from "./replay-effects.js";

const easeOut = (progress) => 1 - (1 - clamp01(progress)) ** 2;

export function prepareLegacyCombo(events, rate) {
  const points = [];
  let lastValue = 0;
  const sample = (point, time) => {
    const age = (time - point.time) / rate;
    if (point.combo) {
      return {
        count: point.combo,
        scaleY: point.increment ? 1 + 0.4 * (1 - easeOut(age / 300)) : 1,
        alpha: point.increment
          ? point.alpha + (1 - point.alpha) * clamp01(age / 120)
          : 1,
      };
    }
    const progress = clamp01(age / (point.previous * 20 || 1));
    return {
      count: Math.round(point.previous * (1 - progress)),
      scaleY: point.scaleY,
      alpha: point.alpha + (0.5 - point.alpha) * clamp01(age / 300),
      burst: age < 200 ? point.previous : 0,
      burstScale: 1 + 3 * clamp01(age / 200),
      burstAlpha: 0.8 * (1 - clamp01(age / 200)),
    };
  };
  for (const { time, combo } of events) {
    if (combo === lastValue) continue;
    const last = points[points.length - 1];
    const pose = last ? sample(last, time) : null;
    points.push({
      time,
      combo,
      increment: combo === lastValue + 1,
      previous: pose?.count || 0,
      alpha: pose?.alpha || 0,
      scaleY: pose?.scaleY || 1,
    });
    lastValue = combo;
  }
  return (time) => {
    const point = points[upperBound(points, time, (point) => point.time) - 1];
    return point ? sample(point, time) : null;
  };
}

export function drawLegacyCombo(renderer, pose, x, y, scaleX, scaleY) {
  if (!pose) return;
  const { legacyComboDigits: digits = renderer.assets.digits, comboOverlap } =
    renderer.assets;
  const paint = (count, w, h, alpha, additive) => {
    if (!count || !alpha) return;
    const glyphs = Array.from(
      String(count),
      (digit) => digits[Number(digit)],
    ).filter(Boolean);
    if (!glyphs.length) return;
    const width =
      glyphs.reduce((sum, glyph) => sum + glyph.width, 0) -
      comboOverlap * (glyphs.length - 1);
    const height = Math.max(...glyphs.map((glyph) => glyph.height));
    let left = x - (width * w) / 2;
    for (const glyph of glyphs) {
      renderer.surface.draw(
        glyph.image,
        left,
        y + (height / 2 - glyph.height) * h,
        glyph.width * w,
        glyph.height * h,
        alpha,
        additive,
        false,
        additive ? { tint: renderer.stage.comboBreakColor } : undefined,
      );
      left += (glyph.width - comboOverlap) * w;
    }
  };
  paint(
    pose.burst,
    scaleX * pose.burstScale,
    scaleY * pose.burstScale,
    pose.burstAlpha,
    true,
  );
  paint(pose.count, scaleX, scaleY * pose.scaleY, pose.alpha, false);
}
