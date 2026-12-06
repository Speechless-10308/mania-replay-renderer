import { texture } from "./graphics.js";
import { mixLazerColour } from "./lazer-colour.js";
import { loadHudImage } from "./lazer-hud-assets.js";

const groups = {
  "#b2ff66": {
    NF: "no-fail",
    EZ: "easy",
    HT: "half-time",
    DC: "daycore",
    NR: "no-release",
    SR: "simplified-rhythm",
  },
  "#ff6666": {
    HD: "hidden",
    HR: "hard-rock",
    SD: "sudden-death",
    PF: "perfect",
    DT: "double-time",
    NC: "nightcore",
    FL: "flashlight",
    FI: "fade-in",
    BL: "blinds",
    AC: "accuracy-challenge",
    CO: "cover",
    ST: "strict-tracking",
    TC: "traceable",
  },
  "#66ccff": {
    AT: "autoplay",
    CN: "cinema",
    RX: "relax",
    AP: "autopilot",
    SO: "spun-out",
  },
  "#8c66ff": {
    CL: "classic",
    RD: "random",
    MR: "mirror",
    DA: "difficulty-adjust",
    HO: "hold-off",
    IN: "invert",
    CS: "constant-speed",
    "1K": "one-key",
    "2K": "two-keys",
    "3K": "three-keys",
    "4K": "four-keys",
    "5K": "five-keys",
    "6K": "six-keys",
    "7K": "seven-keys",
    "8K": "eight-keys",
    "9K": "nine-keys",
    "10K": "ten-keys",
    DS: "dual-stages",
    AL: "alternate",
    SG: "single-tap",
    SW: "swap",
    TP: "target-practice",
  },
  "#ff66ab": {
    WU: "wind-up",
    WD: "wind-down",
    AS: "adaptive-speed",
    MU: "muted",
    NS: "no-scope",
    SY: "synesthesia",
    AD: "approach-different",
    BM: "bloom",
    BR: "barrel-roll",
    BU: "bubbles",
    DF: "deflate",
    DP: "depth",
    FF: "floating-fruits",
    FR: "freeze-frame",
    GR: "grow",
    MF: "moving-fast",
    MG: "magnetised",
    RP: "repel",
    SI: "spin-in",
    TR: "transform",
    WG: "wiggle",
  },
  "#ffcc22": {
    NM: "no-mod",
    TD: "touch-device",
    SV2: "score-v2",
    V2: "score-v2",
  },
};
const definitions = new Map();
const typeOrder = [
  "#b2ff66",
  "#ff6666",
  "#8c66ff",
  "#66ccff",
  "#ff66ab",
  "#ffcc22",
];
for (const [type, colour] of typeOrder.entries()) {
  const icons = groups[colour];
  for (const [label, icon] of Object.entries(icons))
    definitions.set(label, { colour, icon, type });
}
const badges = new Map();

function canonical(label) {
  const acronym = label.trim().toUpperCase();
  return /^(?:SCORE\s*V2|V2)$/.test(acronym) ? "SV2" : acronym;
}

export function orderLazerMods(mods) {
  return mods
    .map((mod) => ({ ...mod, acronym: canonical(mod.acronym) }))
    .sort((a, b) => {
      const type =
        (definitions.get(a.acronym)?.type ?? 4) -
        (definitions.get(b.acronym)?.type ?? 4);
      return type || a.acronym.localeCompare(b.acronym, "en");
    });
}

export function lazerModIcon(label, settings) {
  const acronym = canonical(label);
  const rate = settings?.speed_change;
  const defaultRate = ["DT", "NC"].includes(acronym)
    ? 1.5
    : ["HT", "DC"].includes(acronym)
      ? 0.75
      : null;
  const customRate =
    defaultRate && Number.isFinite(rate) && rate !== defaultRate;
  const details = customRate ? `${rate.toFixed(2)}x` : "";
  const adjusted =
    customRate ||
    Object.keys(settings || {}).some((key) => key !== "speed_change");
  const key = `${acronym}:${details}:${Boolean(adjusted)}`;
  if (!badges.has(key)) badges.set(key, makeIcon(acronym, details, adjusted));
  return badges.get(key);
}

async function makeIcon(label, details, adjusted) {
  const { colour, icon } = definitions.get(label) || { colour: "#8c66ff" };
  const [background, glyph, extender] = await Promise.all([
    loadHudImage("mods/background.png"),
    icon ? loadHudImage(`mods/mod-${icon}.png`) : null,
    details ? loadHudImage("mods/extender.png") : null,
  ]);
  if (!background) return null;
  const width = extender ? 174 : 80;
  const height = 80;
  const foreground = mixLazerColour("#000000", colour, 0.1);
  const drawTinted = (ctx, image, paint, w, h, center = 80) => {
    const sprite = texture(w * 2, h * 2, (layer) => {
      layer.drawImage(image, 0, 0, w * 2, h * 2);
      const tint = paint
        .slice(1)
        .match(/../g)
        .map((channel) => parseInt(channel, 16) / 255);
      const pixels = layer.getImageData(
        0,
        0,
        layer.canvas.width,
        layer.canvas.height,
      );
      for (let i = 0; i < pixels.data.length; i += 4)
        for (let channel = 0; channel < 3; channel++)
          pixels.data[i + channel] *= tint[channel];
      layer.putImageData(pixels, 0, 0);
    });
    ctx.drawImage(sprite, center - w, height - h, w * 2, h * 2);
  };
  const image = texture(width * 2, height * 2, (ctx) => {
    if (extender) {
      const w = 116;
      const h = Math.min(80, (w * extender.height) / extender.width);
      drawTinted(ctx, extender, foreground, w, h, 232);
      ctx.fillStyle = colour;
      ctx.font = "700 50px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(details, 244, 82, 143);
    }
    drawTinted(ctx, background, colour, 80, (80 * 100) / 135);
    if (glyph)
      drawTinted(ctx, glyph, foreground, (80 * 131) / 135, (80 * 92) / 135);
    else {
      ctx.fillStyle = foreground;
      ctx.font = "bold 38px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 80, height, 105);
    }
    if (adjusted) {
      ctx.fillStyle = foreground;
      ctx.beginPath();
      ctx.arc(128, 28, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colour;
      ctx.font = "bold 25px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚙", 128, 29);
    }
  });
  return { image, width, height };
}
