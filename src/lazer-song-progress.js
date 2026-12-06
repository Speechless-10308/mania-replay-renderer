// Song progress layout and density sampling follow osu!lazer's HUD components.
import { roundedRect } from "./graphics.js";
import { bitmapText } from "./lazer-hud-assets.js";
import { clamp01 } from "./replay-effects.js";

export function songDensity({ first, last, notes }) {
  const density = new Int32Array(200);
  const interval = Math.max(1, last - first + 1) / density.length;
  for (const note of notes) {
    const start = Math.max(0, Math.floor((note.time - first) / interval));
    const end = Math.min(
      density.length - 1,
      Math.floor((note.end - first) / interval),
    );
    for (let i = start; i <= end; i++) density[i]++;
  }
  const peak = Math.max(1, ...density);
  return Array.from(density, (count) => count / peak);
}

const formatTime = (seconds) => {
  const value = Math.abs(seconds);
  return `${seconds < 0 ? "-" : ""}${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
};

export function progressPose({ first, last }, time) {
  const elapsed = time - first;
  const length = last - first;
  // SongProgressInfo updates both labels when the displayed elapsed second changes.
  const currentSecond = Math.floor(Math.min(elapsed, length) / 1000);
  return {
    progress: clamp01(elapsed / Math.max(1, length)),
    elapsed: formatTime(currentSecond),
    remaining: formatTime(
      Math.max(0, Math.floor(length / 1000 - currentSecond)),
    ),
  };
}

// ArgonSongProgressGraph overlays five additive tiers on the whole track.
export function argonDensityTiers(density) {
  return density.map((value) => Math.min(5, 1 + Math.floor(value * 5)));
}

export function songProgressDrawable(
  component,
  pose,
  width,
  density,
  fonts,
  argonHeight = 10,
) {
  const options = component.Settings || {};
  const argon = component.type === "ArgonSongProgress";
  const rotation = (Number(component.Rotation) || 0) * (Math.PI / 180);
  const rotated = Math.abs(Math.sin(rotation)) > 0.7;
  const showGraph = options.show_graph !== false;
  const showTime = options.show_time !== false;
  const graphHeight = showGraph && !argon ? 36 : 0;
  const barHeight = argon ? argonHeight : 5;
  const labels = argon
    ? 28
    : showTime
      ? rotated
        ? 94
        : 22
      : showGraph
        ? 15
        : 0;
  const height = labels + graphHeight + barHeight;
  const n = Math.ceil(width / 6);
  const column = Math.floor(n * pose.progress);
  const current = Math.min(width, Math.round(pose.progress * width * 2) / 2);
  const percentage = Math.floor(100 * pose.progress);
  return {
    height,
    handleTop: argon ? height - barHeight : Math.max(0, labels - 15),
    value: `${current}/${barHeight}/${column}/${pose.elapsed}/${pose.remaining}/${percentage}`,
    draw(ctx) {
      const barY = height - barHeight;
      const fill =
        options.accent_colour === "#FFFFFF" || !options.accent_colour
          ? "#ddffff"
          : options.accent_colour;
      if (argon) {
        ctx.save();
        roundedRect(ctx, 0, barY, width, barHeight, 5);
        ctx.clip();
        ctx.fillStyle = "rgba(51,51,51,0.3)";
        ctx.fillRect(0, barY, width, barHeight);
        if (current > 0) {
          ctx.fillStyle = "#e6e6e6";
          roundedRect(ctx, 0, barY, current, barHeight, 5);
          ctx.fill();
        }
        if (showGraph) {
          const tiers = argonDensityTiers(density);
          // Render contiguous runs without rounding segment boundaries to pixels.
          ctx.globalCompositeOperation = "lighter";
          let first = 0;
          for (let i = 1; i <= tiers.length; i++) {
            if (tiers[i] === tiers[first]) continue;
            ctx.fillStyle = `rgba(51,51,51,${tiers[first] * 0.1})`;
            ctx.fillRect(
              (first * width) / tiers.length,
              barY,
              ((i - first) * width) / tiers.length,
              barHeight,
            );
            first = i;
          }
        }
        ctx.restore();
      } else {
        ctx.fillStyle = "#0008";
        ctx.fillRect(0, barY, width, barHeight);
        ctx.fillStyle = fill;
        ctx.fillRect(0, barY, current, barHeight);
        if (showGraph) {
          for (let i = 0; i < n; i++) {
            const rows = Math.floor(
              density[Math.floor((i / n) * density.length)] * 6,
            );
            for (let j = 0; j < 6; j++) {
              ctx.fillStyle =
                j < rows ? (i <= column ? fill : "#fff8") : "#ffffff14";
              ctx.fillRect(i * 6, barY - (j + 1) * 6, 4, 4);
            }
          }
          const handleX = Math.max(5, Math.min(width - 5, current));
          ctx.fillStyle = "#fff";
          ctx.fillRect(handleX - 1, labels, 2, height - labels);
          roundedRect(ctx, handleX - 4, labels - 15, 8, 15, 4);
          ctx.fill();
        }
      }
      if (!showTime) return;
      const colour = argon ? "#fff" : "#ddffff";
      const font = argon ? fonts.label : fonts.numeric;
      const fontSize = argon ? 18 : rotated ? 20 : 16;
      const text = (label, x, align) => {
        const glyphs = bitmapText(font, label, fontSize);
        ctx.save();
        if (rotated) {
          ctx.translate(x, 8);
          ctx.rotate(-rotation);
          if (glyphs) glyphs.draw(ctx, 0, -fontSize / 2, colour);
        } else if (glyphs) {
          glyphs.draw(ctx, x - glyphs.width * align, 0, colour);
        }
        ctx.restore();
      };
      text(pose.elapsed, rotated ? 12 : 0, 0);
      if (!argon) text(`${percentage}%`, width / 2, 0.5);
      text(pose.remaining, rotated ? width - 14 : width, 1);
    },
  };
}
