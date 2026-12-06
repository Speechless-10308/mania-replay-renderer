// Based on osu!lazer ResultsScreen, AccuracyCircle and HitEventTimingDistributionGraph.
import { JUDGEMENTS } from "./format.js";
import { roundedRect, texture } from "./graphics.js";
import { bitmapText } from "./lazer-hud-assets.js";
import { lazerStarRating } from "./lazer-colour.js";
import { maniaPerformance, timedManiaDifficulty } from "./lazer-performance.js";
import { lazerModExpandedGap, lazerModSize } from "./lazer-mod-flow.js";
import { clamp01 } from "./replay-effects.js";
import { formatAccuracy } from "./replay-score.js";

const labels = ["PERFECT", "GREAT", "GOOD", "OK", "MEH", "MISS"];
const colours = [
  "#99eeff",
  "#66ccff",
  "#b3d944",
  "#88b300",
  "#ffcc00",
  "#ff3333",
];
const grades = [
  ["D", 0, 0.7, "#ff5a5a", "#512525"],
  ["C", 0.7, 0.8, "#ff8e5d", "#473625"],
  ["B", 0.8, 0.9, "#e3b130", "#553a2b"],
  ["A", 0.9, 0.95, "#88da20", "#275227"],
  ["S", 0.95, 0.99, "#02b5c3", "#ffd966"],
  ["SS", 0.99, 1, "#de31ae", "#ffd966"],
];
const tau = 2 * Math.PI;
const ease = (progress, exponent = 5) =>
  1 - (1 - clamp01(progress)) ** exponent;
const number = new Intl.NumberFormat("en-US");
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const lazerResultsDuration = 5050;
// ScorePanel has a 360-unit body and sits above the 50-unit button row.
const unit = 488 / 360;
const panelLeft = 20 * unit;
const panelWidth = 360 * unit;
const panelCentre = panelLeft + panelWidth / 2;
const footerTop = 1080 - 50 * unit;
const panelBottom = footerTop - 5 * unit;
const cardBodyTop = panelBottom - 586 * unit;
const cardTop = cardBodyTop - 53 * unit;
const cardY = (position) => cardBodyTop + position * unit;
const statsLeft = 405 * unit;
const statsWidth = 1920 - statsLeft - 25 * unit;
const statsTop = cardY(14);
const chartTop = statsTop + 95.5 * unit;
const tagsTop = chartTop + 261 * unit;

export function resultTiming(hits, rate) {
  const events = hits.filter(
    ({ result, error }) => result && Number.isFinite(error),
  );
  let maximum = 0;
  let mean = 0;
  let squares = 0;
  for (const [index, hit] of events.entries()) {
    maximum = Math.max(maximum, Math.abs(hit.error));
    const error = hit.error / rate;
    const delta = error - mean;
    mean += delta / (index + 1);
    squares += delta * (error - mean);
  }
  const step = Math.max(1, Math.ceil(maximum / 50));
  const bins = Array.from({ length: 101 }, () => JUDGEMENTS.map(() => 0));
  let roundUp = true;
  for (const { error, result } of events) {
    const position = Math.abs(error / step);
    const middle = position % 1 === 0.5;
    const index = middle
      ? Math.floor(position) + Number(roundUp)
      : Math.round(position);
    if (middle) roundUp = !roundUp;
    const slot = JUDGEMENTS.indexOf(result);
    if (slot >= 0) bins[50 + Math.sign(error) * index][slot]++;
  }
  return {
    bins,
    step,
    mean: mean * rate,
    unstableRate: events.length
      ? 10 * Math.sqrt(squares / events.length)
      : null,
  };
}

function pane(
  ctx,
  x,
  y,
  w,
  h,
  radius = 27,
  top = "#3c3c3df5",
  bottom = "#303030f5",
) {
  const fill = ctx.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, top);
  fill.addColorStop(1, bottom);
  roundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

function text(
  ctx,
  value,
  x,
  y,
  size,
  {
    align = "left",
    colour = "#fff",
    weight = 400,
    font,
    fixed = false,
    spacing = 0,
    max = 1920,
  } = {},
) {
  const message = String(value).slice(0, 512);
  let run = bitmapText(font, message, size, fixed, spacing);
  if (run && run.width > max) {
    const letters = Array.from(message);
    let low = 0;
    let high = letters.length;
    while (low < high) {
      const length = (low + high) >>> 1;
      const candidate = bitmapText(
        font,
        letters.slice(0, length).join("") + "...",
        size,
        fixed,
        spacing,
      );
      if (candidate?.width <= max) {
        run = candidate;
        low = length + 1;
      } else high = length;
    }
  }
  if (run && run.width <= max) {
    run.draw(
      ctx,
      x -
        (align === "center"
          ? run.width / 2
          : align === "right"
            ? run.width
            : 0),
      y - size / 2,
      colour,
    );
    return;
  }
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.fillText(message, x, y, max);
}

function centeredPair(
  ctx,
  first,
  second,
  x,
  y,
  size,
  small,
  font,
  secondFont,
  fixed = false,
) {
  const a = bitmapText(font, first, size, fixed, fixed ? -2 * unit : 0);
  const b = bitmapText(secondFont, second, small, fixed, fixed ? -2 * unit : 0);
  if (!a || !b) {
    text(ctx, first + second, x, y, size, { align: "center", font });
    return;
  }
  const left = x - (a.width + b.width) / 2;
  a.draw(ctx, left, y - size / 2, "#fff");
  b.draw(ctx, left + a.width, y + size / 2 - small, "#fff");
}

function gradeCircle(ctx, x, y, score, fonts, time) {
  const grow = ease(time / 200);
  if (grow <= 0) return;
  const band = ease((time - 150) / 800, 10);
  const accuracy = score.accuracy;
  const ss = score.rank === "SS" || score.rank === "SSH";
  const threshold = [0.7, 0.8, 0.9, 0.95].find(
    (value) => Math.abs(accuracy - value) < 1 / 360,
  );
  const aligned = threshold
    ? threshold + Math.sign(accuracy >= threshold ? 1 : -1) / 360
    : accuracy;
  const target = ss
    ? 1
    : Math.max(0, Math.min(aligned, 0.99 - 1 / 360) - 0.001);
  const progress = target * ease((time - 450) / 3000, 10);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(grow, grow);
  const arc = (start, end, radius, width, colour) => {
    if (end <= start) return;
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(0, 0, radius, start * tau - Math.PI / 2, end * tau - Math.PI / 2);
    ctx.stroke();
  };
  arc(0, 1, 141, 31, "#353535");
  const ring = ctx.createLinearGradient(0, -156, 0, 156);
  ring.addColorStop(0, "#7cf6ff");
  ring.addColorStop(1, "#baffa9");
  arc(0, progress, 141, 31, ring);
  const rankLetter = score.rank.replace(/H$/, "");
  const achieved = grades.findIndex(([rank]) => rank === rankLetter);
  for (const [i, [rank, start, end, colour, letter]] of grades.entries()) {
    arc(start + 1 / 360, Math.min(band, end - 1 / 360), 119, 6, colour);
    if (i > achieved || time < 450 || !target) continue;
    const marker =
      rank === "SS"
        ? 1
        : start + (end - start) / (rank === "A" || rank === "S" ? 4 : 2);
    const threshold = Math.min(0.99, start);
    const arrival = 450 + 3000 * (1 - (1 - clamp01(threshold / target)) ** 0.1);
    const opacity = clamp01((time - arrival) / 50);
    if (!opacity) continue;
    const angle = tau * marker - Math.PI / 2;
    const bx = 184 * Math.cos(angle);
    const by = 176 * Math.sin(angle);
    ctx.save();
    ctx.globalAlpha = opacity;
    pane(ctx, bx - 19, by - 9, 38, 18, 9, colour, colour);
    text(ctx, rank, bx, by, 14, {
      align: "center",
      colour: score.rank.endsWith("H") && i >= 4 ? "#d7effa" : letter,
      font: fonts.numeric,
    });
    ctx.restore();
  }
  const age = time - 1950;
  if (age > 0) {
    ctx.globalAlpha = ease(age / 200);
    ctx.shadowColor = grades[achieved]?.[3] || "#3f3f3f";
    ctx.shadowBlur = 7 + 16 * (1 - ease(age / 1200));
    text(
      ctx,
      rankLetter,
      0,
      7 - (achieved < 3 ? 15 * (1 - ease(age / 200)) : 0),
      76 * unit,
      {
        align: "center",
        font: fonts.numeric,
        spacing: -15 * unit,
      },
    );
  }
  ctx.restore();
}

function timingPlot(ctx, timing, fonts, age) {
  const { bins, step, mean, unstableRate } = timing;
  const x = 580;
  const width = 1276;
  const stepX = width / bins.length;
  const baseline = chartTop + 178.5 * unit;
  const height = 138 * unit;
  const progress = ease(age / 300);
  const opacity = ctx.globalAlpha;
  const maximum = Math.max(
    1,
    ...bins.map((bin) => bin.reduce((sum, count) => sum + count, 0)),
  );
  for (const [i, bin] of bins.entries()) {
    const left = x + i * stepX;
    const shapes = [];
    let offset = 0;
    for (const [j, count] of bin.entries()) {
      if (!count) continue;
      const length = ((0.98 * height * count) / maximum) * progress;
      const colour = i === 50 && !shapes.length ? "#ffffff" : colours[j];
      shapes.push({ bottom: baseline - offset, length, colour });
      offset += length;
    }
    const minimum = height * 0.02;
    if (!shapes.length)
      shapes.push({
        bottom: baseline,
        length: 0,
        colour: i === 50 ? "#ffffff" : "#808080",
      });
    for (let j = shapes.length - 1; j >= 0; j--) {
      const { bottom, length, colour } = shapes[j];
      pane(
        ctx,
        left,
        bottom - length - minimum,
        stepX - 1,
        length + minimum,
        7,
        colour,
        colour,
      );
    }
    if (i === 50) {
      pane(
        ctx,
        left,
        baseline - height - 5,
        stepX - 1,
        4,
        2,
        "#ffc3cf",
        "#ffc3cf",
      );
      pane(ctx, left, baseline + 2, stepX - 1, 4, 2, "#ffc3cf", "#ffc3cf");
    }
  }
  for (let i = -5; i <= 5; i++) {
    ctx.globalAlpha = opacity * (1 - 0.16 * Math.abs(i));
    text(
      ctx,
      i > 0 ? `+${step * i * 10}` : String(step * i * 10),
      x + (width * (i + 5)) / 10,
      baseline + 10 * unit,
      13 * unit,
      {
        align: "center",
        font: fonts.semibold,
        colour: i === 0 ? "#ffc3cf" : "#fff",
      },
    );
  }
  ctx.globalAlpha = opacity;
  const offset =
    unstableRate === null
      ? "–"
      : `${Math.abs(mean).toFixed(2)} ms ${mean < 0 ? "early" : "late"}`;
  const summaryY = baseline + 37 * unit;
  text(ctx, "Average hit error", 573, summaryY, 13 * unit, {
    font: fonts.regular,
  });
  text(ctx, offset, 1863, summaryY, 13 * unit, {
    align: "right",
    font: fonts.semibold,
  });
  text(ctx, "Unstable rate (UR)", 573, summaryY + 14 * unit, 13 * unit, {
    font: fonts.regular,
  });
  text(
    ctx,
    unstableRate?.toFixed(2) ?? "–",
    1863,
    summaryY + 14 * unit,
    13 * unit,
    {
      align: "right",
      font: fonts.semibold,
    },
  );
}

export function createLazerResults(canvas, model, score, skin, resolution = 1) {
  const { map, replay, effects, simulation, mods } = model;
  const fonts = skin?.resultAssets || {};
  const rate = effects.rate;
  const timing = resultTiming(simulation.hits, rate);
  const strains = timedManiaDifficulty(map.notes, map.keys, rate);
  const stars = strains[strains.length - 1]?.stars || 0;
  const star = lazerStarRating(stars);
  const notes = map.notes.reduce(
    (sum, note) => sum + (note.end !== note.time ? 2 : 1),
    0,
  );
  const count = JUDGEMENTS.reduce(
    (sum, hit) => sum + (score.counts[hit] || 0),
    0,
  );
  const value = JUDGEMENTS.reduce(
    (sum, hit) => sum + hit * (score.counts[hit] || 0),
    0,
  );
  const modMultiplier =
    (mods.some(({ acronym }) => acronym === "NF") ? 0.75 : 1) *
    (mods.some(({ acronym }) => acronym === "EZ") ? 0.5 : 1);
  const achieved = Number(
    replay.lazer?.pp ??
      maniaPerformance(stars, value, Math.max(count, notes), modMultiplier),
  );
  const maximum = maniaPerformance(stars, notes * 320, notes, modMultiplier);
  const comboResults = new Set([
    "miss",
    "meh",
    "ok",
    "good",
    "great",
    "perfect",
    "largetickhit",
    "largetickmiss",
    "legacycomboincrease",
    "combobreak",
    "slidertailhit",
  ]);
  const recordedMaximum = Object.entries(
    replay.lazer?.maximum_statistics || {},
  ).reduce(
    (sum, [name, count]) =>
      sum +
      (Number.isSafeInteger(count) &&
      comboResults.has(name.replace(/_/g, "").toLowerCase())
        ? count
        : 0),
    0,
  );
  const bestCombo = Math.max(score.combo, recordedMaximum || notes);
  const metadata = map.metadata;
  const ppRatio = maximum ? clamp01(achieved / maximum) : 0;
  const date = Number.isFinite(+replay.date)
    ? dateFormat.format(replay.date)
    : "";
  const modArt = (skin?.modSprites || []).filter(([, mod]) => mod?.image);
  const modHeight = 0.5 * lazerModSize * unit;
  const modGap = 0.5 * lazerModExpandedGap * unit;
  const modWidths = modArt.map(
    ([, mod]) => (modHeight * mod.width) / mod.height,
  );
  const modTotal = modWidths.reduce(
    (total, width, index) => total + width + (index ? modGap : 0),
    0,
  );
  const modeSize = 20 * unit;
  const itemGap = 5 * unit;
  const starText = bitmapText(
    fonts.bold,
    star.text,
    14.4 * unit,
    "0",
    -1.4 * unit,
  );
  const starsWidth =
    (16 + 8 + 3) * unit + Math.max(25 * unit, starText?.width || 0);
  const maxRow = panelWidth - 2 * 10 * unit;
  const fixedWidth = starsWidth + modeSize + itemGap + (modTotal ? itemGap : 0);
  const modScale = Math.min(1, (maxRow - fixedWidth) / Math.max(1, modTotal));
  const avatar = skin?.avatar || fonts.guest;
  const background = texture(
    Math.max(480, Math.round(640 * resolution)),
    Math.max(270, Math.round(360 * resolution)),
    (ctx) => {
      const { width, height } = ctx.canvas;
      ctx.fillStyle = "#15151e";
      ctx.fillRect(0, 0, width, height);
      if (!model.background) return;
      const image = model.background;
      const scale = Math.max(width / image.width, height / image.height) * 1.1;
      ctx.filter = `blur(${width / 90}px) brightness(0.72)`;
      ctx.drawImage(
        image,
        (width - image.width * scale) / 2,
        (height - image.height * scale) / 2,
        image.width * scale,
        image.height * scale,
      );
      ctx.filter = "none";
      ctx.fillStyle = "#15182265";
      ctx.fillRect(0, 0, width, height);
    },
  );
  const ctx = canvas.getContext("2d");
  let last;
  return (elapsed) => {
    const time = Math.min(lazerResultsDuration, Math.max(0, elapsed));
    if (last === time) return false;
    last = time;
    ctx.setTransform(canvas.width / 1920, 0, 0, canvas.height / 1080, 0, 0);
    ctx.drawImage(background, 0, 0, 1920, 1080);
    const label = (value, x, y, size, options) =>
      text(ctx, value, x, y, size, {
        font: fonts.regular,
        ...options,
      });
    const heading = (value, top) => {
      const x = statsLeft + 12 * unit;
      const y = top + 18 * unit;
      label(value, x, y, 16 * unit, { font: fonts.bold, weight: 700 });
      ctx.fillStyle = "#66ffcc";
      const run = bitmapText(fonts.bold, value, 16 * unit);
      ctx.fillRect(
        x,
        y + 10 * unit,
        run?.width || ctx.measureText(value).width,
        2 * unit,
      );
    };
    ctx.save();
    const enter = ease(time / 400);
    ctx.translate(-28 * (1 - enter), 0);
    pane(
      ctx,
      panelLeft,
      cardTop,
      panelWidth,
      panelBottom - cardTop,
      20 * unit,
      "#444444",
      "#333333",
    );
    pane(
      ctx,
      panelLeft,
      cardBodyTop,
      panelWidth,
      panelBottom - cardBodyTop,
      20 * unit,
      "#555555",
      "#333333",
    );
    const avatarSize = 80 * unit;
    const avatarX = panelCentre - avatarSize / 2;
    const avatarY = cardTop - 48 * unit;
    if (avatar) {
      ctx.save();
      roundedRect(ctx, avatarX, avatarY, avatarSize, avatarSize, 20 * unit);
      ctx.clip();
      const size = Math.min(avatar.width, avatar.height);
      ctx.drawImage(
        avatar,
        (avatar.width - size) / 2,
        (avatar.height - size) / 2,
        size,
        size,
        avatarX,
        avatarY,
        avatarSize,
        avatarSize,
      );
      ctx.restore();
    }
    const centred = (value, y, size, options) =>
      label(value, panelCentre, y, size * unit, {
        align: "center",
        max: maxRow,
        ...options,
      });
    centred(replay.player, avatarY + 89 * unit, 16, { font: fonts.semibold });
    centred(metadata.Title || "Untitled", cardY(21), 20, {
      font: fonts.semibold,
    });
    centred(metadata.Artist || "", cardY(38), 14, { font: fonts.semibold });
    gradeCircle(ctx, panelCentre, cardY(200), score, fonts, time);
    const roll = (delay = 450) => ease((time - delay) / 3000, 10);
    if (time >= 450) {
      ctx.save();
      ctx.shadowColor = "#0008";
      ctx.shadowOffsetY = 3 * unit;
      centred(number.format(Math.round(score.score * roll())), cardY(349), 60, {
        font: fonts.light || fonts.regular,
        fixed: "0",
        spacing: -5 * unit,
      });
      ctx.restore();
    }
    const rowY = cardY(392);
    const modX = panelCentre - (fixedWidth + modTotal * modScale) / 2;
    const pillHeight = (14.4 + 4) * unit;
    pane(
      ctx,
      modX,
      rowY - pillHeight / 2,
      starsWidth,
      pillHeight,
      pillHeight / 2,
      star.background,
      star.background,
    );
    const starX = modX + 12 * unit;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      const radius = (i % 2 ? 1.9 : 4) * unit;
      ctx.lineTo(
        starX + radius * Math.cos(angle),
        rowY + radius * Math.sin(angle),
      );
    }
    ctx.closePath();
    ctx.fillStyle = star.foreground;
    ctx.fill();
    label(star.text, modX + (starsWidth + 11 * unit) / 2, rowY, 14.4 * unit, {
      align: "center",
      colour: star.foreground,
      font: fonts.bold,
      fixed: "0",
      spacing: -1.4 * unit,
    });
    const modeLeft = modX + starsWidth + itemGap;
    ctx.beginPath();
    ctx.arc(modeLeft + modeSize / 2, rowY, modeSize / 2, 0, tau);
    ctx.fillStyle = star.background;
    ctx.fill();
    if (fonts.mania)
      ctx.drawImage(
        fonts.mania,
        modeLeft,
        rowY - modeSize / 2,
        modeSize,
        modeSize,
      );
    let modLeft = modeLeft + modeSize + itemGap;
    modArt.forEach(([, mod], i) => {
      ctx.drawImage(
        mod.image,
        modLeft,
        rowY - (modHeight * modScale) / 2,
        modWidths[i] * modScale,
        modHeight * modScale,
      );
      modLeft += (modWidths[i] + modGap) * modScale;
    });
    centred(metadata.Version || "", cardY(413), 16, { font: fonts.semibold });
    if (metadata.Creator)
      centeredPair(
        ctx,
        "mapped by ",
        metadata.Creator,
        panelCentre,
        cardY(428),
        12 * unit,
        12 * unit,
        fonts.regular,
        fonts.semibold,
      );
    const statsX = panelLeft + 10 * unit;
    const stat = (name, value, x, y, width, colour, delay, maximum) => {
      const centre = x + width / 2;
      const dim = name === "PP" && (!replay.lazer?.pp || score.rank === "F");
      ctx.save();
      if (dim) ctx.globalAlpha *= 0.5;
      pane(ctx, x, y, width - 1, 12 * unit, 6 * unit, "#242424", "#242424");
      label(name, centre, y + 6 * unit, 12 * unit, {
        align: "center",
        colour,
        font: fonts.semibold,
      });
      if (time >= delay && maximum !== undefined)
        centeredPair(
          ctx,
          String(value),
          `/${maximum}`,
          centre,
          y + 23 * unit,
          20 * unit,
          12 * unit,
          fonts.regular,
          fonts.regular,
          "0",
        );
      else if (time >= delay)
        label(value, centre, y + 23 * unit, 20 * unit, {
          align: "center",
          fixed: "0",
          spacing: -2 * unit,
        });
      ctx.restore();
    };
    const accuracy = score.accuracy * ease((time - 450) / 1500, 2);
    const statY = cardY(451.5);
    const statWidth = maxRow / 3;
    stat(
      "Accuracy",
      formatAccuracy(accuracy, "lazer"),
      statsX,
      statY,
      statWidth,
      "#fff",
      450,
    );
    stat(
      "Max combo",
      Math.round(score.combo * roll(650)),
      statsX + statWidth,
      statY,
      statWidth,
      "#fff",
      650,
      bestCombo,
    );
    stat(
      "PP",
      Math.round(achieved * roll(850)),
      statsX + 2 * statWidth,
      statY,
      statWidth,
      "#fff",
      850,
    );
    JUDGEMENTS.forEach((result, i) => {
      const delay = 1050 + 200 * i;
      stat(
        labels[i],
        Math.round((score.counts[result] || 0) * roll(delay)),
        statsX + (statWidth * i) / 2,
        statY + 37 * unit,
        statWidth / 2,
        colours[i],
        delay,
      );
    });
    centred(date ? `Played on ${date}` : "", panelBottom - 13 * unit, 10, {
      font: fonts.semibold,
    });
    ctx.restore();
    ctx.globalAlpha = ease((time - 120) / 350);
    const statPane = (top, height) =>
      pane(
        ctx,
        statsLeft,
        top,
        statsWidth,
        height * unit,
        20 * unit,
        "#404040cc",
        "#2e2e2ef2",
      );
    const performanceY = statsTop + 56 * unit;
    statPane(statsTop, 86);
    heading("Performance Breakdown", statsTop);
    label("Difficulty", 574, performanceY, 13 * unit);
    pane(ctx, 649, performanceY - 3, 492, 6, 3, "#a0a0a0", "#a0a0a0");
    if (ppRatio > 0)
      pane(
        ctx,
        649,
        performanceY - 3,
        492 * ppRatio * ease(time / 750),
        6,
        3,
        "#66ffcc",
        "#66ffcc",
      );
    label(`${Math.round(ppRatio * 100)}%`, 1156, performanceY, 13 * unit);
    ctx.fillStyle = "#242424";
    ctx.fillRect(1216, performanceY - 13 * unit, 3 * unit, 26 * unit);
    label("Achieved PP", 1252, performanceY - 6.5 * unit, 13 * unit, {
      colour: "#66ffcc",
    });
    label("Maximum", 1252, performanceY + 6.5 * unit, 13 * unit, {
      colour: "#aaa",
    });
    label(Math.round(achieved), 1863, performanceY - 6.5 * unit, 13 * unit, {
      align: "right",
      colour: "#66ffcc",
    });
    label(Math.round(maximum), 1863, performanceY + 6.5 * unit, 13 * unit, {
      align: "right",
      colour: "#aaa",
    });
    statPane(chartTop, 252);
    heading("Timing Distribution", chartTop);
    timingPlot(ctx, timing, fonts, time - 200);
    statPane(tagsTop, 108);
    heading("Beatmap tags", tagsTop);
    label(
      "Beatmap tags unavailable offline",
      575,
      tagsTop + 54 * unit,
      13 * unit,
      {
        max: 1260,
        colour: "#a5e6d6",
      },
    );
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#323232";
    ctx.fillRect(0, footerTop, 1920, 1080 - footerTop);
    return true;
  };
}
