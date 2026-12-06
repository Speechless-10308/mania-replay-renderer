import { texture } from "./graphics.js";

const resources = new Map();
const url = (file) => `${import.meta.env.BASE_URL}lazer-hud/${file}`;

function loadImage(src, crossOrigin = false) {
  return new Promise((resolve) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = "anonymous";
    const finish = (value) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      if (!value) image.removeAttribute("src");
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 5000);
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

function resource(key, load) {
  if (!resources.has(key)) resources.set(key, load());
  return resources.get(key);
}

export function loadHudImage(path) {
  return resource(path, () => loadImage(url(path)));
}

export async function loadLazerResultAssets() {
  const [regular, semibold, bold, light, numeric, guest, mania] =
    await Promise.all([
      font("torus-regular"),
      font("torus-semibold"),
      font("torus-bold"),
      font("torus-light"),
      font("venera-bold"),
      loadHudImage("avatar-guest.png"),
      loadHudImage("ruleset-mania.png"),
    ]);
  return { regular, semibold, bold, light, numeric, guest, mania };
}

function font(name) {
  return resource(name, async () => {
    try {
      const [image, data] = await Promise.all([
        loadImage(url(`${name}.png`)),
        fetch(url(`${name}.json`)).then((response) => response.json()),
      ]);
      return image ? { ...data, image, colours: new Map() } : null;
    } catch {
      return null;
    }
  });
}

export async function loadLazerHudAssets(layout) {
  if (!layout) return null;
  const kinds = new Set(layout.map(({ kind }) => kind));
  const argonCounters = layout.some(
    ({ type, kind }) =>
      type === "ArgonPerformancePointsCounter" ||
      (/^Argon/.test(type) &&
        ["score", "accuracy", "combo", "judgements", "ur"].includes(kind)),
  );
  const argonJudgements = layout.some(
    ({ type }) => type === "ArgonManiaComboCounter",
  );
  const [numeric, label, player, guest, argon, meterIcons] = await Promise.all([
    kinds.has("judgements") ||
    kinds.has("maxCombo") ||
    kinds.has("progress") ||
    kinds.has("pp") ||
    ["bpm", "cps", "ur"].some((kind) => kinds.has(kind))
      ? font("venera-bold")
      : null,
    argonCounters || kinds.has("keys") || kinds.has("progress")
      ? font("torus-bold")
      : null,
    kinds.has("player") || argonJudgements ? font("torus-regular") : null,
    kinds.has("avatar")
      ? resource("guest", () => loadImage(url("avatar-guest.png")))
      : null,
    argonCounters
      ? resource("argon", async () =>
          Promise.all(
            [
              ...Array.from({ length: 10 }, (_, i) => i),
              "wireframes",
              "dot",
              "percentage",
              "x",
            ].map((name) => loadImage(url(`argon-${name}.png`))),
          ),
        )
      : null,
    kinds.has("errors")
      ? resource("meterIcons", () =>
          Promise.all(
            ["hare", "tortoise"].map((name) => loadImage(url(`${name}.png`))),
          ),
        )
      : null,
  ]);
  return { numeric, label, player, guest, argon, meterIcons };
}

export function loadLazerAvatar(userId) {
  return Number.isSafeInteger(userId) && userId > 1
    ? loadImage(`https://a.ppy.sh/${userId}`, true)
    : Promise.resolve(null);
}

export async function readLazerAvatar(file) {
  const source = URL.createObjectURL(file);
  try {
    return await loadImage(source);
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function bitmapText(font, value, size, fixed = false, spacing = 0) {
  if (!font) return null;
  let width = 0;
  let previous;
  const glyphs = [];
  for (const char of value) {
    const code = char.codePointAt(0);
    const glyph = font.glyphs[code];
    if (!glyph) return null;
    const [x, y, w, h, dx, dy, advance] = glyph;
    const reference =
      fixed === true
        ? 109
        : fixed && /^\d$/.test(char)
          ? fixed.codePointAt(0)
          : null;
    const slot = (reference && font.glyphs[reference]?.[6]) || advance;
    if (!reference) width += font.kernings[`${previous},${code}`] || 0;
    glyphs.push({
      code,
      x,
      y,
      w,
      h,
      left: width + dx + (slot - advance) / 2,
      top: dy,
    });
    width += slot + (spacing * font.lineHeight) / size;
    previous = code;
  }
  const scale = size / font.lineHeight;
  return {
    width: Math.max(0, width * scale - spacing),
    draw(ctx, x, y, colour) {
      if (!font.colours.has(colour)) font.colours.set(colour, new Map());
      const tinted = font.colours.get(colour);
      for (const glyph of glyphs) {
        if (!glyph.w || !glyph.h) continue;
        if (!tinted.has(glyph.code)) {
          tinted.set(
            glyph.code,
            texture(glyph.w, glyph.h, (ctx) => {
              ctx.drawImage(
                font.image,
                glyph.x,
                glyph.y,
                glyph.w,
                glyph.h,
                0,
                0,
                glyph.w,
                glyph.h,
              );
              ctx.globalCompositeOperation = "source-in";
              ctx.fillStyle = colour;
              ctx.fillRect(0, 0, glyph.w, glyph.h);
            }),
          );
        }
        ctx.drawImage(
          tinted.get(glyph.code),
          x + glyph.left * scale,
          y + glyph.top * scale,
          glyph.w * scale,
          glyph.h * scale,
        );
      }
    },
  };
}
