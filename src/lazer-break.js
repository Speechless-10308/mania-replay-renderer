// osu!lazer's BreakOverlay, sampled with the chart clock for preview and export.
import { grade, upperBound } from "./format.js";
import { texture } from "./graphics.js";
import { t } from "./i18n.js";
import { bitmapText } from "./lazer-hud-assets.js";
import { lazerRank } from "./lazer-score.js";
import { clamp01 } from "./replay-effects.js";
import { formatAccuracy } from "./replay-score.js";

const fadeTime = 325;
const reference = 480 / 768;
// BreakInfoLine uses Yellow for its label and YellowLight for its value.
export const breakInfoColours = { label: "#ffcc22", value: "#ffdd55" };
const ease = (value) => 1 - (1 - clamp01(value)) ** 5;
const mix = (from, to, progress) => from + (to - from) * progress;

export function prepareBreakPeriods(breaks) {
  const periods = breaks.filter(
    ({ start, end }) => end - start >= fadeTime * 2,
  );
  return (time) => {
    const entry = periods[upperBound(periods, time, ({ start }) => start) - 1];
    if (!entry || time >= entry.end) return null;
    const duration = entry.end - entry.start;
    const elapsed = time - entry.start;
    const remaining = entry.end - time;
    return {
      elapsed,
      seconds: Math.ceil(remaining / 1000),
      fraction:
        remaining > fadeTime
          ? clamp01((remaining - fadeTime * 2) / (duration - fadeTime))
          : 0,
      opacity: Math.min(clamp01(elapsed / fadeTime), remaining / fadeTime),
      spread:
        ease(elapsed / fadeTime) *
        (1 - ease((fadeTime - remaining) / fadeTime)),
    };
  };
}

export function prepareLazerBreak(model, fonts) {
  if (!model.map.breaks?.length) return null;
  const at = prepareBreakPeriods(model.map.breaks);
  const glow = texture(320, 320, (ctx) => {
    const gradient = ctx.createRadialGradient(160, 160, 0, 160, 160, 160);
    gradient.addColorStop(0, "#444a");
    gradient.addColorStop(0.35, "#39393966");
    gradient.addColorStop(1, "#0000");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 320, 320);
  });
  const arrow = (w, blur, opacity) =>
    texture(w, w, (ctx) => {
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.shadowBlur = blur;
      ctx.shadowColor = "#c8ffff";
      ctx.lineWidth = w * 0.095;
      if (opacity < 1) ctx.filter = `blur(${w / 13}px)`;
      ctx.strokeStyle = `rgba(224,255,255,${opacity})`;
      ctx.beginPath();
      ctx.moveTo(w * 0.35, w * 0.23);
      ctx.lineTo(w * 0.64, w * 0.5);
      ctx.lineTo(w * 0.35, w * 0.77);
      ctx.stroke();
    });
  const near = arrow(92, 13, 1);
  const far = arrow(185, 15, 0.5);
  let key;
  let text;
  return (renderer, time, state) => {
    const pose = at(time);
    if (!pose || !pose.opacity) return;
    const { surface, width } = renderer;
    const x = width / 2;
    const mid = 240;
    surface.draw(glow, x - 172, mid - 172, 344, 344, pose.opacity);
    for (const [sign, flip] of [
      [-1, false],
      [1, true],
    ]) {
      const distance = width * mix(0.6, 0.22, pose.spread);
      const distant = width * mix(0.7, 0.38, pose.spread);
      surface.draw(
        far,
        x + sign * (distant + 46) - 61,
        mid - 61,
        122,
        122,
        pose.opacity,
        false,
        false,
        { flipX: flip },
      );
      surface.draw(
        near,
        x + sign * (distance + 21) - 31,
        mid - 31,
        62,
        62,
        pose.opacity,
        false,
        false,
        { flipX: flip },
      );
    }
    const length = width * 0.3 * ease(pose.elapsed / fadeTime) * pose.fraction;
    if (length > 0) {
      const height = Math.min(5, length);
      renderer.rect(
        x - length / 2 + height / 2,
        mid - height / 2,
        length - height,
        height,
        "#fff",
        pose.opacity,
      );
      const cap = roundCap();
      surface.draw(
        cap,
        x - length / 2,
        mid - height / 2,
        height,
        height,
        pose.opacity,
      );
      surface.draw(
        cap,
        x + length / 2 - height,
        mid - height / 2,
        height,
        height,
        pose.opacity,
      );
    }
    const { counts } = model.simulation.statsAt(time);
    const rank =
      model.scoringMode === "lazer"
        ? lazerRank(counts, state.accuracy, model.mods)
        : grade({ counts, mods: model.replay.mods });
    const accuracy = formatAccuracy(state.accuracy, model.scoringMode);
    const heading = t("当前进度").toUpperCase();
    const accuracyLabel = t("准确率");
    const gradeLabel = t("评级");
    const next = [
      pose.seconds,
      heading,
      accuracyLabel,
      accuracy,
      gradeLabel,
      rank,
    ].join("/");
    if (key !== next) {
      if (text) {
        surface.releaseTexture?.(text.countdown);
        surface.releaseTexture?.(text.info);
      }
      const countdown = texture(320, 80, (ctx) => {
        ctx.scale(2, 2);
        const digits = bitmapText(fonts?.numeric, String(pose.seconds), 33);
        if (digits) digits.draw(ctx, 80 - digits.width / 2, 0, "#fff");
        else {
          ctx.fillStyle = "#fff";
          ctx.font = "30px system-ui";
          ctx.textAlign = "center";
          ctx.fillText(String(pose.seconds), 80, 29);
        }
      });
      const info = texture(320, 110, (ctx) => {
        ctx.scale(2, 2);
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.font = "600 11px system-ui";
        ctx.fillText(heading, 80, 17);
        ctx.textAlign = "right";
        ctx.fillStyle = breakInfoColours.label;
        ctx.font = "400 13px system-ui";
        ctx.fillText(accuracyLabel, 78, 37);
        ctx.fillText(gradeLabel, 78, 54);
        ctx.textAlign = "left";
        ctx.fillStyle = breakInfoColours.value;
        ctx.font = "700 13px system-ui";
        ctx.fillText(accuracy, 82, 37);
        ctx.fillText(rank, 82, 54);
      });
      text = { countdown, info };
      key = next;
    }
    const offset = 50 * reference * (1 - ease(pose.elapsed / fadeTime));
    surface.draw(
      text.countdown,
      x - 80 * reference - offset,
      mid - 49 * reference,
      160 * reference,
      40 * reference,
      pose.opacity,
    );
    surface.draw(
      text.info,
      x - 80 * reference + offset,
      mid + 12 * reference,
      160 * reference,
      55 * reference,
      pose.opacity,
    );
  };
}

let cap;
function roundCap() {
  return (cap ||= texture(16, 16, (ctx) => {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(8, 8, 8, 0, Math.PI * 2);
    ctx.fill();
  }));
}
