import {
  displayMods,
  FADE_IN,
  FLASHLIGHT,
  HIDDEN,
  JUDGEMENTS,
} from "./format.js";
import { rankingNumberOptions, rankingNumberOrigin } from "./ranking-layout.js";
import {
  loadLazerHudAssets,
  loadLazerResultAssets,
} from "./lazer-hud-assets.js";
import { lazerModIcon, orderLazerMods } from "./lazer-mod-icons.js";
import { legacyHud, ppGlyph } from "./lazer-skin.js";

const characters = "0123456789.%×";
const glyphName = { ".": "dot", "%": "percent", "×": "x", [ppGlyph]: "pp" };
const stableFontAtlasSize = 512;
const previous = new WeakMap();
const artNames = [
  "ranking-title",
  "ranking-panel",
  "ranking-maxcombo",
  "ranking-accuracy",
  "ranking-graph",
  "pause-replay",
  "menu-back",
  "scorebar-bg",
];
const modNames = {
  NF: "nofail",
  EZ: "easy",
  HD: "hidden",
  HR: "hardrock",
  SD: "suddendeath",
  DT: "doubletime",
  HT: "halftime",
  NC: "nightcore",
  FL: "flashlight",
  PF: "perfect",
  FI: "fadein",
  RD: "random",
  "Score V2": "scorev2",
  SV2: "scorev2",
  MR: "mirror",
};

export async function loadSkinDisplay(
  skin,
  mods,
  replayMods,
  profile = skin.format,
  scoringMode = profile,
) {
  skin = skin.lazerAssetView(profile);
  const lazerMods = profile === "lazer" || scoringMode === "lazer";
  const lazerHud =
    skin.lazer?.hud || (profile === "lazer" ? legacyHud() : null);
  const hudSprites = new Map(
    await Promise.all(
      (lazerHud || [])
        .filter(
          ({ kind, Settings }) =>
            kind === "sprite" && typeof Settings?.sprite_name === "string",
        )
        .map(async ({ Settings }) => [
          Settings.sprite_name,
          await skin.load(Settings.sprite_name),
        ]),
    ),
  );
  const prefix = skin.config.fonts.get("scoreprefix") || "score";
  const overlap = Number(skin.config.fonts.get("scoreoverlap")) || 0;
  const animationRate = Number(skin.config.general.get("animationframerate"));
  const backFrames = skin.fallback ? skin.ownAnimationSources("menu-back") : [];
  const grades = ["SS", "SSH", "S", "SH", "A", "B", "C", "D"];
  const modsForDisplay = replayMods
    ? replayMods
    : mods
      ? displayMods(mods)
          .split(" · ")
          .filter((label) => label in modNames)
          .map((acronym) => ({ acronym }))
      : [];
  const shownMods = lazerMods ? orderLazerMods(modsForDisplay) : modsForDisplay;
  const [
    digits,
    badges,
    art,
    modSprites,
    health,
    results,
    cursor,
    customBack,
    hudAssets,
    resultAssets,
  ] = await Promise.all([
    Promise.all(
      Array.from(
        lazerHud?.some(({ type }) => type === "LegacyPerformancePointsCounter")
          ? characters + ppGlyph
          : characters,
        async (char) => [
          char,
          await skin.load(`${prefix}-${glyphName[char] || char}`),
        ],
      ),
    ),
    Promise.all(
      grades.map(async (grade) => [
        grade,
        await skin.load(`ranking-${grade.replace(/^SS/, "X")}`),
      ]),
    ),
    Promise.all(artNames.map(async (name) => [name, await skin.load(name)])),
    Promise.all(
      shownMods.map(async ({ acronym: label, settings }) => [
        label,
        lazerMods
          ? await lazerModIcon(label, settings)
          : modNames[label]
            ? await skin.load(`selection-mod-${modNames[label]}`)
            : null,
      ]),
    ),
    skin.animation("scorebar-colour"),
    Promise.all(
      JUDGEMENTS.map(async (result) => [
        result,
        await skin.maniaRankingSprite(result),
      ]),
    ),
    skin.menuCursor(),
    skin.fallback
      ? skin
          .loadOwn("menu-back-0")
          .then((frame) => frame || skin.loadOwn("menu-back"))
      : null,
    loadLazerHudAssets(lazerHud),
    scoringMode === "lazer" ? loadLazerResultAssets() : null,
  ]);
  let legacyHealth;
  if (lazerHud?.some(({ kind, legacy }) => kind === "health" && legacy)) {
    // LegacyHealthDisplay gets the complete bar from the provider of scorebar-bg.
    for (let provider = skin; provider; provider = provider.fallback) {
      const background = await provider.loadOwn("scorebar-bg");
      if (!background) continue;
      legacyHealth = [
        background,
        ...(await Promise.all([
          provider.ownAnimation("scorebar-colour"),
          provider.loadOwn("scorebar-marker"),
          provider.loadOwn("scorebar-ki"),
          provider.loadOwn("scorebar-kidanger"),
          provider.loadOwn("scorebar-kidanger2"),
        ])),
      ];
      break;
    }
  }
  const stableDigits = new Map(
    digits.map(([char, glyph]) => {
      const image = glyph && glyph.image;
      // Oversized glyphs still advance the text in stable, even when their texture
      // cannot fit into the score font atlas.
      const oversized =
        image &&
        (image.naturalWidth > stableFontAtlasSize ||
          image.naturalHeight > stableFontAtlasSize);
      return [char, oversized ? { ...glyph, image: null } : glyph];
    }),
  );
  return {
    digits: new Map(digits),
    stableDigits,
    badges: new Map(badges),
    art: new Map(art),
    modSprites,
    lazerMods,
    lazerLayout: profile === "lazer",
    health,
    healthFrameRate: Math.max(1, animationRate || 60),
    results: new Map(results),
    cursor,
    customBack,
    backAnimation:
      customBack && backFrames.length > 1
        ? {
            frames: [() => Promise.resolve(customBack), ...backFrames.slice(1)],
            frameRate:
              Number.isFinite(animationRate) && animationRate > 0
                ? animationRate
                : backFrames.length,
          }
        : null,
    overlap,
    lazerHud,
    hudSprites,
    hudAssets,
    resultAssets,
    legacyHealth,
  };
}

export function skinNumber(
  element,
  value,
  display,
  { fixed = false, overlap, profile = "stable" } = {},
) {
  const last = previous.get(element);
  if (
    last &&
    last.value === value &&
    last.display === display &&
    last.fixed === fixed &&
    last.overlap === overlap &&
    last.profile === profile
  )
    return;
  previous.set(element, { value, display, fixed, overlap, profile });
  paintGlyphs(
    element,
    value,
    numberGlyphs(value, display, { fixed, overlap, profile }),
  );
}

export function numberGlyphs(
  value,
  display,
  { fixed = false, overlap, profile = "stable", ranking = false } = {},
) {
  const digits =
    display && (profile === "lazer" ? display.digits : display.stableDigits);
  const glyphs = digits ? Array.from(value, (char) => digits.get(char)) : [];
  return layoutGlyphs(
    glyphs,
    display
      ? {
          fixedWidth: fixed && digits.get("0") ? digits.get("0").width : 0,
          overlap: overlap === undefined ? display.overlap : overlap,
          ranking,
        }
      : {},
  );
}

export function skinRankingNumber(element, value, display, placement, profile) {
  const run = numberGlyphs(
    value,
    display,
    rankingNumberOptions(placement, profile),
  );
  const { x, y } = rankingNumberOrigin(placement, run);
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  element.style.setProperty("--sprite-scale", placement.zoom);
  paintGlyphs(element, value, run);
}

export function skinBadge(element, title, sprite) {
  paintGlyphs(element, title, layoutGlyphs(sprite ? [sprite] : []));
}

export function rankBadge(skin, grade, mods) {
  if (
    (grade === "S" || grade === "SS") &&
    mods & (HIDDEN | FLASHLIGHT | FADE_IN)
  ) {
    const silver = skin.badges.get(`${grade}H`);
    if (silver) return silver;
  }
  return skin.badges.get(grade);
}

function layoutGlyphs(
  glyphs,
  { overlap = 0, fixedWidth = 0, ranking = false } = {},
) {
  if (!glyphs.length || !glyphs.every(Boolean)) return null;
  const spacing = Math.max(-10, Math.min(10, overlap));
  const paintHeight = Math.max(...glyphs.map((glyph) => glyph.height));
  const positions = [];
  let width = 0;
  let paintLeft = 0;
  let paintRight = 0;
  for (const glyph of glyphs) {
    const slot =
      ranking && fixedWidth ? fixedWidth : Math.max(glyph.width, fixedWidth);
    const offset = Math.max(0, (slot - glyph.width) / 2);
    const x = width + (ranking ? Math.trunc(offset) : offset);
    positions.push({
      glyph,
      x,
      y: ranking ? 0 : paintHeight - glyph.height,
    });
    paintLeft = Math.min(paintLeft, x);
    paintRight = Math.max(paintRight, x + glyph.width);
    width += slot - spacing;
  }
  if (!(ranking && fixedWidth)) width += spacing;
  return {
    positions,
    width,
    height: ranking ? glyphs[0].height : paintHeight,
    paintLeft,
    paintWidth: Math.max(width, paintRight) - paintLeft,
    paintHeight,
  };
}

function paintGlyphs(element, title, layout) {
  if (!layout) {
    element.textContent = title;
    return;
  }
  let canvas = element.querySelector("canvas");
  let text = element.querySelector(".sr-only");
  if (!canvas) {
    element.textContent = "";
    text = document.createElement("span");
    text.className = "sr-only";
    canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    element.append(text, canvas);
  }
  if (text.textContent !== title) text.textContent = title;
  const { positions, paintWidth, paintHeight, paintLeft } = layout;
  const pixelWidth = Math.ceil(paintWidth * 2);
  const pixelHeight = Math.ceil(paintHeight * 2);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  if (canvas.style.getPropertyValue("--sprite-width") !== String(paintWidth))
    canvas.style.setProperty("--sprite-width", paintWidth);
  if (canvas.style.getPropertyValue("--sprite-left") !== String(paintLeft))
    canvas.style.setProperty("--sprite-left", paintLeft);
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, pixelWidth, pixelHeight);
  for (const { glyph, x, y } of positions) {
    if (glyph.image)
      context.drawImage(
        glyph.image,
        (x - paintLeft) * 2,
        y * 2,
        glyph.width * 2,
        glyph.height * 2,
      );
  }
}
