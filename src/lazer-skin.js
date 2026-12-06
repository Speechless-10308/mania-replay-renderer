import { LocalizedError } from "./i18n.js";
import { JUDGEMENTS, upperBound } from "./format.js";
import { roundedRect, texture } from "./graphics.js";
import {
  drawLegacyLazerHitErrorMeter,
  drawLazerHitErrorMeter,
  legacyLazerMeterSize,
} from "./hit-error-meter.js";
import { formatAccuracy } from "./replay-score.js";
import { bitmapText } from "./lazer-hud-assets.js";
import { prepareManiaPerformance } from "./lazer-performance.js";
import { drawLegacyCombo, prepareLegacyCombo } from "./lazer-combo.js";
import { clamp01 } from "./replay-effects.js";
import { prepareLazerHealth } from "./lazer-health.js";
import { prepareHudExtras } from "./lazer-hud-extras.js";
import {
  lazerModContractedGap,
  lazerModExpandedGap,
  lazerModSize,
} from "./lazer-mod-flow.js";
import {
  progressPose,
  songDensity,
  songProgressDrawable,
} from "./lazer-song-progress.js";
import {
  argonCounter,
  drawArgonHealth,
  drawArgonKeys,
  drawArgonWedge,
  prepareArgonCombo,
  prepareArgonKeys,
} from "./argon-hud.js";

export const lazerSkinFile =
  /(?:^|[/\\])(?:skininfo|mainhudcomponents)\.json$/i;
export const ppGlyph = "\uebd9";
const names = ["PERFECT", "GREAT", "GOOD", "OK", "MEH", "MISS"];
const colours = [
  "#8aeaff",
  "#55ccff",
  "#b4dd22",
  "#88b300",
  "#ffcc00",
  "#ff1a40",
];
const componentTypes = {
  LegacyScoreCounter: "score",
  ArgonScoreCounter: "score",
  DefaultScoreCounter: "score",
  LegacyAccuracyCounter: "accuracy",
  ArgonAccuracyCounter: "accuracy",
  DefaultAccuracyCounter: "accuracy",
  LegacyComboCounter: "combo",
  LegacyDefaultComboCounter: "combo",
  LegacyManiaComboCounter: "combo",
  ArgonComboCounter: "combo",
  ArgonManiaComboCounter: "combo",
  DefaultComboCounter: "combo",
  LongestComboCounter: "maxCombo",
  BPMCounter: "bpm",
  ClicksPerSecondCounter: "cps",
  ArgonUnstableRateCounter: "ur",
  TrianglesUnstableRateCounter: "ur",
  ArgonPerformancePointsCounter: "pp",
  LegacyPerformancePointsCounter: "pp",
  TrianglesPerformancePointsCounter: "pp",
  JudgementCounterDisplay: "judgements",
  ArgonJudgementCounterDisplay: "judgements",
  LegacyHealthDisplay: "health",
  DefaultHealthDisplay: "health",
  ArgonHealthDisplay: "health",
  ArgonWedgePiece: "wedge",
  LegacySongProgress: "progress",
  DefaultSongProgress: "progress",
  ArgonSongProgress: "progress",
  BarHitErrorMeter: "errors",
  LegacyBarHitErrorMeter: "errors",
  ColourHitErrorMeter: "errors",
  DefaultRankDisplay: "rank",
  LegacyRankDisplay: "rank",
  SkinnableModDisplay: "mods",
  BoxElement: "box",
  BigBlackBox: "box",
  SkinnableSprite: "sprite",
  TextElement: "text",
  BeatmapAttributeText: "beatmapAttribute",
  ScoreAttributeText: "scoreAttribute",
  PlayerName: "player",
  PlayerAvatar: "avatar",
  ArgonKeyCounterDisplay: "keys",
  DefaultKeyCounterDisplay: "keys",
};
const anchorNames = {
  TopLeft: 9,
  CentreLeft: 10,
  BottomLeft: 12,
  TopCentre: 17,
  Centre: 18,
  BottomCentre: 20,
  TopRight: 33,
  CentreRight: 34,
  BottomRight: 36,
};

function parseJson(text) {
  try {
    return text ? JSON.parse(text.replace(/^\uFEFF/, "")) : null;
  } catch {
    throw new LocalizedError("lazer 皮肤布局 JSON 无效。");
  }
}

function anchor(code) {
  code = anchorNames[code] ?? code;
  return [
    code & 32 ? 1 : code & 16 ? 0.5 : 0,
    code & 4 ? 1 : code & 2 ? 0.5 : 0,
  ];
}

function defaultHud() {
  return [
    {
      Type: "ArgonWedgePiece",
      Anchor: 9,
      Origin: 9,
      Position: { x: 0, y: 17 },
      Width: 336,
      Height: 76,
    },
    {
      Type: "ArgonHealthDisplay",
      Anchor: 9,
      Origin: 9,
      Position: { x: 51, y: 20 },
      Width: 306,
      Height: 50,
    },
    {
      Type: "ArgonScoreCounter",
      Anchor: 9,
      Origin: 33,
      Position: { x: 251, y: 51 },
      Settings: { show_label: false },
    },
    {
      Type: "ArgonAccuracyCounter",
      Anchor: 33,
      Origin: 33,
      Position: { x: -20, y: 20 },
    },
    {
      Type: "ArgonPerformancePointsCounter",
      Anchor: 33,
      Origin: 33,
      Scale: { x: 0.8, y: 0.8 },
      Position: { x: -20, y: 73 },
    },
    {
      Type: "ArgonManiaComboCounter",
      Anchor: 17,
      Origin: 18,
      Position: { x: 0, y: 200 },
      Settings: { show_label: false },
    },
    {
      Type: "BarHitErrorMeter",
      Anchor: 10,
      Origin: 10,
    },
    {
      Type: "BarHitErrorMeter",
      Anchor: 34,
      Origin: 10,
      Scale: { x: -1, y: 1 },
    },
    {
      Type: "ArgonKeyCounterDisplay",
      Anchor: 36,
      Origin: 36,
      Position: { x: -36, y: -66 },
    },
    {
      Type: "ArgonSongProgress",
      Anchor: 20,
      Origin: 20,
      Width: 1,
      Scale: { x: 0.9, y: 1 },
      Position: { x: 0, y: -10 },
    },
  ];
}

function builtInHud(theme) {
  if (theme === "argon" || theme === "argon-pro") return defaultHud();
  if (theme === "triangles")
    return [
      { Type: "DefaultHealthDisplay", Anchor: 17, Origin: 17, Width: 0.98 },
      {
        Type: "DefaultScoreCounter",
        Anchor: 17,
        Origin: 17,
        Position: { x: 0, y: 30 },
      },
      {
        Type: "DefaultAccuracyCounter",
        Anchor: 17,
        Origin: 33,
        Position: { x: -117, y: 35 },
      },
      {
        Type: "DefaultComboCounter",
        Anchor: 17,
        Origin: 9,
        Position: { x: 117, y: 35 },
      },
      {
        Type: "TrianglesPerformancePointsCounter",
        Anchor: 17,
        Origin: 17,
        Position: { x: 0, y: 73 },
      },
      {
        Type: "DefaultKeyCounterDisplay",
        Anchor: 36,
        Origin: 36,
        Position: { x: -10, y: -83 },
      },
      {
        Type: "DefaultSongProgress",
        Anchor: 20,
        Origin: 20,
        Width: 0.98,
        Position: { x: 0, y: -10 },
      },
      { Type: "BarHitErrorMeter", Anchor: 10, Origin: 10 },
      {
        Type: "BarHitErrorMeter",
        Anchor: 34,
        Origin: 10,
        Scale: { x: -1, y: 1 },
      },
    ];
  return [
    {
      Type: "LegacyScoreCounter",
      Anchor: 33,
      Origin: 33,
      Position: { x: -10, y: 0 },
      Scale: { x: 0.96, y: 0.96 },
    },
    {
      Type: "LegacyAccuracyCounter",
      Anchor: 33,
      Origin: 33,
      Position: { x: -17, y: 9 },
      Scale: { x: 0.576, y: 0.576 },
      followLegacyScore: true,
    },
    {
      Type: "LegacySongProgress",
      Anchor: 33,
      Origin: 34,
      Position: { x: -18, y: 0 },
      followLegacyAccuracy: true,
    },
    { Type: "LegacyHealthDisplay", Anchor: 9, Origin: 9 },
    {
      Type: "LegacyManiaComboCounter",
      Anchor: 17,
      Origin: 18,
      Position: { x: 0, y: 0 },
      useSkinPosition: true,
    },
    {
      Type: "LegacyBarHitErrorMeter",
      Anchor: 20,
      Origin: 20,
      Position: { x: 0, y: 0 },
    },
  ];
}

export const legacyHud = () =>
  parseLazerSkin(
    JSON.stringify({
      InstantiationInfo: "osu.Game.Skinning.LegacySkin",
    }),
    null,
  ).hud;

export function parseLazerSkin(metadata, layout) {
  const info = parseJson(metadata);
  const hud = parseJson(layout);
  if (!info && !hud) return null;
  const base = String(info?.InstantiationInfo || "").split(",")[0];
  const argon = /\.Argon(?:Pro)?Skin$/.test(base);
  const argonPro = /\.ArgonProSkin$/.test(base);
  const theme = {
    ArgonSkin: "argon",
    ArgonProSkin: "argon-pro",
    TrianglesSkin: "triangles",
    DefaultLegacySkin: "classic",
    RetroSkin: "retro",
    LegacySkin: "legacy",
  }[base.split(".").pop()];
  const lists = hud?.DrawableInfo;
  const components = Array.isArray(hud)
    ? hud
    : lists
      ? [lists.global, lists.mania]
          .filter(Array.isArray)
          .reduce((all, list) => all.concat(list), [])
      : theme
        ? builtInHud(theme)
        : null;
  const unsupported = [];
  return {
    name: typeof info?.Name === "string" ? info.Name : null,
    argon,
    argonPro,
    theme,
    unsupported,
    hud:
      components &&
      components
        .filter((component) => typeof component?.Type === "string")
        .map((component) => {
          const type = component.Type.split(",")[0].split(".").pop();
          const kind = Object.prototype.hasOwnProperty.call(
            componentTypes,
            type,
          )
            ? componentTypes[type]
            : null;
          if (!kind) {
            unsupported.push(type);
            return null;
          }
          return {
            ...component,
            type,
            kind,
            legacy: type.startsWith("Legacy"),
          };
        })
        .filter(Boolean),
  };
}

const size = (value, fallback) =>
  Number.isFinite(value) && value > 0 ? Math.min(value, 1000) : fallback;
const coordinate = (value) =>
  Number.isFinite(value) ? Math.max(-5000, Math.min(5000, value)) : 0;
const rgba = (value) =>
  typeof value === "string" && /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value)
    ? value
    : "#fff";

export function prepareLazerHud(layout, model, display) {
  if (!layout) return null;
  let measure;
  texture(1, 1, (ctx) => {
    measure = ctx;
  });
  const keys = layout.some(({ kind }) => kind === "keys")
    ? prepareArgonKeys(model.simulation.inputs, model.effects.rate, {
        start: model.map.first - 2000,
        stop: model.simulation.hits[model.simulation.hits.length - 1]?.time,
        breaks: model.map.breaks,
      })
    : null;
  const density = layout.some(
    (component) => component.kind === "progress" && !component.legacy,
  )
    ? songDensity(model.map)
    : null;
  const comboAt = layout.some(({ type }) => type === "LegacyManiaComboCounter")
    ? prepareLegacyCombo(model.simulation.events, model.effects.rate)
    : null;
  const argonComboAt = layout.some(
    ({ type, kind }) => /^Argon/.test(type) && kind === "combo",
  )
    ? prepareArgonCombo(model.simulation.events, model.effects.rate)
    : null;
  const ppAt = layout.some(
    ({ kind }) => kind === "pp" || kind === "scoreAttribute",
  )
    ? prepareManiaPerformance(model)
    : null;
  const healthAt = layout.some(({ kind }) => kind === "health")
    ? prepareLazerHealth(model.simulation.hits, model.effects.rate)
    : null;
  const extraKinds = new Set([
    "bpm",
    "cps",
    "ur",
    "rank",
    "beatmapAttribute",
    "scoreAttribute",
  ]);
  const extrasAt = layout.some(({ kind }) => extraKinds.has(kind))
    ? prepareHudExtras(model)
    : null;
  const fonts = display.hudAssets || {};
  const cache = new Map();
  const progressAreas = [];
  const progressMotions = new Map();
  let hoveredProgress;
  const progressHeight = (component, now) => {
    const motion = progressMotions.get(component);
    if (!motion || now === undefined) return 10;
    const progress = clamp01((now - motion.start) / motion.duration);
    const ease = 1 - (1 - progress) ** (motion.target === 35 ? 2 : 5);
    return motion.from + (motion.target - motion.from) * ease;
  };
  const drawHud = (renderer, time, state, now) => {
    progressAreas.length = 0;
    drawHud.topRightBottom = 0;
    const { stage, surface } = renderer;
    const reference = 480 / 768;
    const viewWidth = renderer.width;
    const stats = model.simulation.statsAt(time);
    const extras = extrasAt?.(time, state, stats);
    const numbers = model.effects.numbersAt(time);
    const introTime = (time - (model.map.first - 2200)) / model.effects.rate;
    const progress = progressPose(model.map, time);
    let scoreBottom = 0;
    let accuracyBounds;
    for (const component of layout) {
      const options = component.Settings || {};
      let width = size(component.Width, 0);
      let height = size(component.Height, 0);
      let value;
      let draw;
      let opacity = 1;
      let rasterScale = 1;
      let pulse = 1;
      let tint;
      let handleTop;
      const font =
        component.kind === "score"
          ? 42
          : component.kind === "combo"
            ? 33
            : component.kind === "text"
              ? 40
              : 25;
      const textColour = rgba(options.text_colour);
      const [ax, ay] = anchor(component.Anchor);
      const [ox, oy] = anchor(component.Origin);
      const legacyCombo = component.type === "LegacyManiaComboCounter";
      const maniaCombo =
        legacyCombo || component.type === "ArgonManiaComboCounter";
      const playfield = legacyCombo;
      const left = playfield ? stage.start : 0;
      const available = playfield ? stage.end - stage.start : viewWidth;
      let x =
        left + ax * available + coordinate(component.Position?.x) * reference;
      const offsetY = coordinate(component.Position?.y) * reference;
      const comboY = component.useSkinPosition
        ? stage.comboY
        : Math.abs(offsetY);
      let y =
        maniaCombo && ay !== 0.5
          ? stage.upsideDown
            ? 480 - comboY
            : comboY
          : ay * 480 + offsetY;
      if (component.followLegacyScore) y += scoreBottom;
      if (component.followLegacyAccuracy && accuracyBounds) {
        x -= accuracyBounds.width;
        y += accuracyBounds.middle;
      }
      const flipX = component.Scale?.x < 0;
      const flipY = component.Scale?.y < 0;
      const scaleX = size(Math.abs(component.Scale?.x), 1) * reference;
      const scaleY = size(Math.abs(component.Scale?.y), 1) * reference;
      if (legacyCombo && ox === 0.5 && oy === 0.5 && !component.Rotation) {
        drawLegacyCombo(renderer, comboAt(time), x, y, scaleX, scaleY);
        continue;
      }
      switch (component.kind) {
        case "bpm":
        case "cps":
        case "ur": {
          value = extras[component.kind];
          const [count, title] = value.split(" ");
          if (component.kind === "ur") opacity = extras.urValid ? 1 : 0.3;
          if (component.type === "ArgonUnstableRateCounter") {
            value = count;
            break;
          }
          const number = bitmapText(fonts.numeric, count, 16, true);
          const cps = component.kind === "cps";
          const label = bitmapText(
            fonts.numeric,
            cps ? "clicks" : title,
            cps ? 6 : 8,
          );
          const unitLabel = cps ? bitmapText(fonts.numeric, "/sec", 6) : null;
          if (number && label) {
            width ||=
              number.width + 2 + Math.max(label.width, unitLabel?.width || 0);
            height ||= 18;
            rasterScale = 2;
            draw = (ctx) => {
              number.draw(ctx, 0, 0, "#ddffff");
              label.draw(ctx, number.width + 2, cps ? 1 : 7, "#ddffff");
              unitLabel?.draw(ctx, number.width + 2, 7, "#ddffff");
            };
          }
          break;
        }
        case "beatmapAttribute":
        case "scoreAttribute":
          value = extras.attribute(component.kind, options, ppAt?.(time));
          break;
        case "text":
          value = String(options.text ?? "Circles!").slice(0, 2048);
          break;
        case "rank": {
          value = extras.rank();
          const sprite = display.badges.get(value);
          if (sprite) {
            width ||= sprite.width;
            height ||= sprite.height;
            draw = (ctx) => ctx.drawImage(sprite.image, 0, 0, width, height);
          }
          break;
        }
        case "box":
          value =
            options.accent_colour ||
            (component.type === "BigBlackBox" ? "#000000" : "#ffffff");
          width ||= 400;
          height ||= 80;
          opacity =
            options.opacity === undefined
              ? 1
              : clamp01(Number(options.opacity) || 0);
          draw = (ctx) => {
            ctx.fillStyle = rgba(value);
            roundedRect(
              ctx,
              0,
              0,
              width,
              height,
              Math.min(width, height) * clamp01(options.corner_radius ?? 0.25),
            );
            ctx.fill();
          };
          break;
        case "sprite": {
          const sprite = display.hudSprites?.get(options.sprite_name);
          if (!sprite) continue;
          value = sprite;
          width ||= sprite.width;
          height ||= sprite.height;
          opacity =
            options.opacity === undefined
              ? 1
              : clamp01(Number(options.opacity) || 0);
          draw = (ctx) => ctx.drawImage(sprite.image, 0, 0, width, height);
          break;
        }
        case "mods": {
          const mods = display.modSprites.filter(([, sprite]) => sprite?.image);
          if (!mods.length) continue;
          const vertical =
            options.direction === 1 || options.direction === "Vertical";
          const extended = options.show_extended_information !== false;
          const widths = mods.map(
            ([, sprite]) =>
              lazerModSize * (extended ? sprite.width / sprite.height : 1),
          );
          const spacing =
            options.expansion_mode_setting === 1 ||
            options.expansion_mode_setting === "AlwaysExpanded"
              ? vertical
                ? -10
                : lazerModExpandedGap
              : lazerModContractedGap;
          const flowWidth = vertical
            ? Math.max(...widths)
            : widths.reduce((sum, w) => sum + w, 0) +
              spacing * (mods.length - 1);
          const flowHeight = vertical
            ? lazerModSize * mods.length + spacing * (mods.length - 1)
            : lazerModSize;
          width ||= flowWidth;
          height ||= flowHeight;
          value = mods.length;
          rasterScale = 2;
          draw = (ctx) => {
            let position = vertical ? flowHeight : flowWidth;
            for (let index = mods.length - 1; index >= 0; index--) {
              const [, sprite] = mods[index];
              position -= vertical ? lazerModSize : widths[index];
              ctx.drawImage(
                sprite.image,
                0,
                0,
                extended ? sprite.image.width : sprite.image.height,
                sprite.image.height,
                vertical ? 0 : position,
                vertical ? position : 0,
                widths[index],
                lazerModSize,
              );
              position -= spacing;
            }
          };
          break;
        }
        case "score":
          value =
            component.type === "ArgonScoreCounter"
              ? String(numbers.score)
              : String(numbers.score).padStart(8, "0");
          break;
        case "accuracy":
          value = formatAccuracy(numbers.accuracy, model.scoringMode);
          break;
        case "combo":
          if (/^Argon/.test(component.type)) {
            const combo = argonComboAt(time);
            value = `${combo.count}${maniaCombo ? "" : "x"}`;
            pulse = combo.scale;
            const fade = Math.round((1 - combo.red) * 255);
            tint = [255, fade, fade, 255];
          } else if (component.type === "LegacyDefaultComboCounter")
            value = `${state.combo}×`;
          else value = state.combo ? String(state.combo) : "";
          break;
        case "maxCombo":
          value = `${stats.maxCombo}x`;
          {
            const combo = bitmapText(fonts.numeric, value, 20);
            const longest = bitmapText(fonts.numeric, "longest", 8);
            const label = bitmapText(fonts.numeric, "combo", 8);
            if (!combo || !longest || !label) break;
            width ||= combo.width + 2 + Math.max(longest.width, label.width);
            height ||= 20;
            rasterScale = 2;
            draw = (ctx) => {
              combo.draw(ctx, 0, 0, "#ffffdd");
              longest.draw(ctx, combo.width + 2, 1, "#ffffdd");
              label.draw(ctx, combo.width + 2, 9, "#ffffdd");
            };
          }
          break;
        case "pp":
          value = String(ppAt(time));
          if (component.type === "LegacyPerformancePointsCounter")
            value += ppGlyph;
          if (component.type === "TrianglesPerformancePointsCounter") {
            const count = bitmapText(fonts.numeric, value.padStart(3, " "), 16);
            const pp = bitmapText(fonts.numeric, "PP", 8);
            if (count && pp) {
              width ||= count.width + pp.width + 3;
              height ||= 18;
              rasterScale = 2;
              draw = (ctx) => {
                count.draw(ctx, 0, 0, "#ddffff");
                pp.draw(ctx, count.width + 3, 8, "#ddffff");
              };
            }
          }
          break;
        case "wedge":
          value = 1;
          width ||= 380;
          height ||= 72;
          rasterScale = 2;
          draw = (ctx) => drawArgonWedge(ctx, width, height);
          break;
        case "player": {
          value = model.replay.player;
          const player = bitmapText(fonts.player, value, 40);
          if (player) {
            width ||= player.width;
            height ||= 40;
            rasterScale = 2;
            draw = (ctx) => player.draw(ctx, 0, 0, textColour);
          }
          break;
        }
        case "avatar": {
          const avatar = display.avatar || fonts.guest;
          if (!avatar) continue;
          width ||= 80;
          height ||= 80;
          value = avatar;
          rasterScale = 2;
          const progress = clamp01((introTime - 200) / 300);
          opacity = 1 - (1 - progress) ** 5;
          draw = (ctx) => {
            const setting = options.corner_radius;
            const radius =
              80 *
              (Number.isFinite(setting)
                ? Math.max(0, Math.min(0.5, setting))
                : 0.25);
            const r = Math.min(radius, width / 2, height / 2);
            ctx.beginPath();
            ctx.moveTo(r, 0);
            ctx.arcTo(width, 0, width, height, r);
            ctx.arcTo(width, height, 0, height, r);
            ctx.arcTo(0, height, 0, 0, r);
            ctx.arcTo(0, 0, width, 0, r);
            ctx.closePath();
            ctx.clip();
            const scale = Math.max(
              width / avatar.width,
              height / avatar.height,
            );
            const w = avatar.width * scale;
            const h = avatar.height * scale;
            ctx.drawImage(avatar, (width - w) / 2, (height - h) / 2, w, h);
          };
          break;
        }
        case "keys": {
          const poses = keys.map((at) => at(time));
          value = poses
            .map(({ count, alpha, label, offset }) =>
              [
                count,
                Math.round(alpha * 100),
                Math.round(label * 100),
                Math.round(offset * 10),
              ].join(":"),
            )
            .join("/");
          width ||= 54.5 * poses.length - 2;
          height ||= 45;
          rasterScale = 2;
          draw = (ctx) => drawArgonKeys(ctx, poses, fonts.label);
          break;
        }
        case "judgements": {
          const vertical = options.flow_direction === 1;
          const rows = JUDGEMENTS.map((result, index) => [
            options.show_judgement_names !== false ? names[index] : "",
            stats.counts[result] || 0,
            colours[index],
            result,
          ]).filter(
            (row, index) =>
              (index || options.show_max_judgement !== false) &&
              (options.mode !== 3 || row[3] === 0),
          );
          if (
            component.type === "ArgonJudgementCounterDisplay" &&
            rows.length &&
            fonts.argon
          ) {
            const counters = rows.map(([label, count, colour]) => ({
              label,
              colour,
              art: argonCounter(fonts, "pp", String(count), {
                show_label: false,
                wireframe_opacity: options.wireframe_opacity,
              }),
            }));
            width ||= vertical ? 64 : counters.length * 68 - 4;
            height ||= vertical ? counters.length * 31 - 4 : 27;
            value = rows.map((row) => row[1]).join("/");
            rasterScale = 2;
            draw = (ctx) =>
              counters.forEach(({ label, colour, art }, i) => {
                const x = vertical ? 0 : i * 68;
                const y = vertical ? i * 31 : 0;
                ctx.save();
                ctx.translate(x, y + 6);
                ctx.scale(0.66, 0.66);
                art?.draw(ctx);
                ctx.restore();
                if (options.show_label !== false)
                  bitmapText(fonts.label, label, 9)?.draw(ctx, x, y, colour);
              });
            break;
          }
          const text = rows.map(([label, count]) => [
            bitmapText(fonts.numeric, String(count), 16, true),
            bitmapText(fonts.numeric, label, 8),
          ]);
          const rowWidths = rows.map(([label, count], i) => {
            measure.font = "16px system-ui";
            const countWidth =
              text[i][0]?.width ?? measure.measureText(String(count)).width;
            measure.font = "8px system-ui";
            const labelWidth =
              text[i][1]?.width ?? measure.measureText(label).width;
            return vertical
              ? Math.max(countWidth, labelWidth)
              : countWidth + labelWidth;
          });
          width ||= vertical
            ? Math.max(1, ...rowWidths)
            : rowWidths.reduce((sum, width) => sum + width + 10, -10);
          height ||= vertical ? 34 * rows.length - 10 : 16;
          rasterScale = 2;
          opacity = 1 - (1 - clamp01(introTime / 250)) ** 5;
          value = rows.map((row) => row[1]).join("/");
          draw = (ctx) => {
            let x = 0;
            rows.forEach(([label, count, color], index) => {
              const y = vertical ? index * 34 : 0;
              const [number, name] = text[index];
              if (number && name) {
                number.draw(ctx, x, y, color);
                name.draw(
                  ctx,
                  vertical ? x : x + number.width,
                  y + (vertical ? 16 : 8),
                  color,
                );
                if (!vertical) x += rowWidths[index] + 10;
                return;
              }
              ctx.fillStyle = color;
              ctx.font = "16px system-ui";
              ctx.fillText(String(count), x, y + 15);
              const labelX = vertical
                ? x
                : x + ctx.measureText(String(count)).width + 2;
              ctx.font = "8px system-ui";
              ctx.fillText(label, labelX, y + (vertical ? 24 : 16));
              if (!vertical) x += rowWidths[index] + 10;
            });
          };
          break;
        }
        case "health": {
          const health = Math.max(0, Math.min(1, state.health));
          const fraction = Math.round(health * 500) / 500;
          const pulse = healthAt(time);
          if (component.type === "ArgonHealthDisplay") {
            width ||= 300;
            if (width <= 1) width *= viewWidth / reference;
            height ||= 50;
            const fill =
              Math.round(fraction * clamp01((introTime + 2250) / 3000) * 500) /
              500;
            const age = (time - pulse.miss) / model.effects.rate;
            const previousHealth =
              age >= 0 && age < 800
                ? model.simulation.at(pulse.miss - 50 * model.effects.rate)
                    .health
                : health;
            const damage =
              Math.max(0, previousHealth - health) *
                (1 - clamp01((age - 500) / 300)) ** 5 || 0;
            const flash = Math.round(pulse.flash * 50) / 50;
            value = `${fill}:${flash}:${damage.toFixed(3)}`;
            rasterScale = 2;
            draw = (ctx) =>
              drawArgonHealth(ctx, width, height, fill, flash, damage);
            break;
          }
          if (component.legacy) {
            const [background, frames, marker, normal, danger, critical] =
              display.legacyHealth || [null, []];
            const frame = Math.floor(
              (Math.max(0, time) * display.healthFrameRate) / 1000,
            );
            const fill = frames[frame % frames.length];
            if (!background && !fill) continue;
            const x = (marker ? 7.5 : 3) * 1.6;
            const y = (marker ? 7.8 : 10) * 1.6;
            const tip =
              marker ||
              (health < 0.2 ? critical : health < 0.5 ? danger : normal);
            width ||= Math.max(background?.width || 0, x + (fill?.width || 0));
            height ||= Math.max(
              background?.height || 0,
              y + (fill?.height || 0),
            );
            const hitAge = Math.min(150, pulse.hitAge);
            value = `${frame % Math.max(1, frames.length)}:${fraction}:${Math.round(hitAge)}`;
            rasterScale = 2;
            draw = (ctx) => {
              if (background)
                ctx.drawImage(
                  background.image,
                  0,
                  0,
                  background.width,
                  background.height,
                );
              if (!fill || !fraction) return;
              const filled = fill.width * fraction;
              ctx.save();
              ctx.beginPath();
              ctx.rect(x, y, filled, fill.height);
              ctx.clip();
              ctx.drawImage(fill.image, x, y, fill.width, fill.height);
              ctx.restore();
              if (!tip?.image) return;
              const atX = x + filled;
              const atY = y + (marker ? fill.height / 2 : 0);
              const drawTip = (scale) => {
                const w = tip.width * scale;
                const h = tip.height * scale;
                ctx.drawImage(tip.image, atX - w / 2, atY - h / 2, w, h);
              };
              if (marker && health >= 0.5)
                ctx.globalCompositeOperation = "lighter";
              drawTip(1.2 - (0.4 * hitAge) / 150);
              if (hitAge < 120) {
                const progress = 1 - (1 - hitAge / 120) ** 2;
                ctx.globalAlpha = 1 - progress;
                if (health >= 0.5) ctx.globalCompositeOperation = "lighter";
                drawTip(1 + progress * (health >= 0.5 ? 1 : 0.6));
              }
            };
            break;
          }
          const isDefault = component.type === "DefaultHealthDisplay";
          width ||= isDefault ? 1 : 280;
          if (width <= 1) width *= viewWidth / reference;
          height ||= isDefault ? 45 : 12;
          const glow = Math.round(pulse.glow * 50) / 50;
          value = `${fraction}:${glow}`;
          draw = (ctx) => {
            const barHeight = isDefault ? Math.min(5, height) : height;
            const y = (height - barHeight) / 2;
            ctx.fillStyle = "#161a24c0";
            ctx.fillRect(0, y, width, barHeight);
            ctx.fillStyle = rgba(options.accent_colour || "#ddffff");
            if (isDefault) {
              ctx.shadowColor = `rgba(34,153,187,${glow})`;
              ctx.shadowBlur = 8;
              ctx.fillRect(0, y, width * fraction, barHeight);
              ctx.shadowBlur = 4;
              ctx.shadowColor = `rgba(126,215,253,${(glow - 0.6) * 2.5})`;
            }
            ctx.fillRect(0, y, width * fraction, barHeight);
          };
          break;
        }
        case "progress": {
          value = Math.round(progress.progress * 120) / 120;
          if (component.legacy) {
            const isIntro = time < model.map.first;
            const elapsed = isIntro
              ? 1 - clamp01((introTime * model.effects.rate) / 2200)
              : value;
            value = `${isIntro}:${elapsed}`;
            width ||= 33;
            height ||= 33;
            draw = (ctx) => {
              const x = width / 2;
              const y = height / 2;
              const radius = Math.min(x, y) - 1;
              if (radius <= 0.5) return;
              ctx.strokeStyle = "#fff";
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(x, y, radius, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = isIntro ? "#c7ff2f99" : "#fff9";
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.arc(
                x,
                y,
                radius - 0.5,
                -Math.PI / 2,
                ((isIntro ? -elapsed : elapsed) * 2 - 0.5) * Math.PI,
                isIntro,
              );
              ctx.fill();
              ctx.fillStyle = "#fff";
              ctx.beginPath();
              ctx.arc(x, y, 2, 0, Math.PI * 2);
              ctx.fill();
            };
            break;
          }
          width =
            options.use_relative_size !== false
              ? (Math.min(2, width || 1) * viewWidth) / reference
              : width || 155;
          const song = songProgressDrawable(
            component,
            progress,
            width,
            density,
            fonts,
            progressHeight(component, now),
          );
          value = song.value;
          height ||= song.height;
          handleTop = song.handleTop;
          rasterScale = 2;
          draw = song.draw;
          break;
        }
        case "errors": {
          if (component.type === "ColourHitErrorMeter") {
            const count = Math.max(
              1,
              Math.min(50, Math.round(Number(options.judgement_count) || 20)),
            );
            const spacing = Math.max(
              0,
              Math.min(10, Number(options.judgement_spacing ?? 2) || 0),
            );
            width ||= 8;
            height ||= count * (8 + spacing) - spacing;
            value = time;
            draw = (ctx) => {
              const hits = model.simulation.hits;
              const rate = model.effects.rate;
              const first = Math.max(0, state.hitIndex - count);
              for (let i = state.hitIndex - 1; i >= first; i--) {
                const { result, time: hitTime } = hits[i];
                const age = clamp01((time - hitTime) / (200 * rate));
                const ease = 1 - (1 - age) ** 5;
                const y =
                  (state.hitIndex - 1 - i) * (8 + spacing) - 8 * (1 - ease);
                ctx.fillStyle = colours[JUDGEMENTS.indexOf(result)] || "#fff";
                ctx.globalAlpha = ease;
                roundedRect(
                  ctx,
                  0,
                  y,
                  width,
                  8,
                  options.judgement_shape === 1 ? 0 : 4,
                );
                ctx.fill();
              }
              ctx.globalAlpha = 1;
            };
            break;
          }
          if (component.type === "LegacyBarHitErrorMeter") {
            const dimensions = legacyLazerMeterSize(model.hitWindows);
            width ||= dimensions.width;
            height ||= dimensions.height;
            rasterScale = 2;
            value = time;
            draw = (ctx) =>
              drawLegacyLazerHitErrorMeter(
                ctx,
                width,
                height,
                model.hitWindows,
                model.simulation.hits,
                state.hitIndex,
                time,
                model.effects.rate,
                model.hitErrorArrowAt(time),
                (3 * reference) / scaleX,
              );
            break;
          }
          width ||= 28;
          height ||= 232;
          value = time;
          draw = (ctx) => {
            drawLazerHitErrorMeter(
              ctx,
              model.hitWindows,
              model.simulation.hits,
              state.hitIndex,
              time,
              model.effects.rate,
              model.lazerHitErrorArrowAt(time),
              options,
              colours,
              fonts.meterIcons,
              (coordinate(component.Rotation) * Math.PI) / 180,
              flipX,
              flipY,
            );
          };
          break;
        }
      }
      if (
        component.type === "ArgonPerformancePointsCounter" ||
        (/^Argon/.test(component.type) &&
          ["score", "accuracy", "combo", "ur"].includes(component.kind))
      ) {
        const counter = argonCounter(fonts, component.kind, value, options);
        if (counter) {
          width ||= counter.width;
          height ||= counter.height;
          rasterScale = 2;
          draw = counter.draw;
        }
      }
      if (value === "") continue;
      const legacy =
        component.legacy &&
        ["score", "accuracy", "combo", "pp"].includes(component.kind);
      const glyphs = legacy
        ? Array.from(value, (char) =>
            component.kind === "combo"
              ? char === "×"
                ? renderer.assets.comboSuffix
                : renderer.assets.legacyComboDigits[Number(char)]
              : display?.digits.get(char),
          )
            .map((glyph, index) => ({ glyph, char: value[index] }))
            .filter(({ glyph }) => glyph?.image)
        : null;
      if (glyphs && !glyphs.length) continue;
      const previous = cache.get(component);
      if (!draw && glyphs) {
        const overlap =
          component.kind === "combo"
            ? renderer.assets.comboOverlap
            : display.overlap;
        const fixed = ["score", "accuracy"].includes(component.kind)
          ? display.digits.get("5")?.width
          : 0;
        const runs = glyphs.map(({ glyph, char }) => ({
          glyph,
          advance: fixed && /^\d$/.test(char) ? fixed : glyph.width,
        }));
        width ||= Math.max(
          1,
          runs.reduce((sum, { advance }) => sum + advance, 0) -
            overlap * (runs.length - 1),
        );
        height ||= Math.max(1, ...runs.map(({ glyph }) => glyph.height));
        draw = (ctx) => {
          let x = 0;
          for (const { glyph, advance } of runs) {
            ctx.drawImage(
              glyph.image,
              x + (advance - glyph.width) / 2,
              height - glyph.height,
              glyph.width,
              glyph.height,
            );
            x += advance - overlap;
          }
        };
      }
      width ||= Math.max(1, String(value).length * font * 0.62);
      height ||= font * 1.25;
      rasterScale = Math.min(rasterScale, 2048 / Math.max(width, height));
      const pixelWidth = Math.ceil(width * rasterScale);
      const pixelHeight = Math.ceil(height * rasterScale);
      let canvas = previous?.canvas;
      if (
        !previous ||
        previous.value !== value ||
        canvas.width !== pixelWidth ||
        canvas.height !== pixelHeight
      ) {
        if (canvas) surface.releaseTexture?.(canvas);
        canvas = texture(pixelWidth, pixelHeight, (ctx) => {
          ctx.scale(rasterScale, rasterScale);
          if (draw) draw(ctx);
          else {
            ctx.fillStyle = textColour;
            ctx.font = `600 ${font}px system-ui, sans-serif`;
            ctx.fillText(String(value).replace(ppGlyph, "pp"), 0, font, width);
          }
        });
        cache.set(component, { canvas, value });
      }
      const w = (pixelWidth * scaleX * pulse) / rasterScale;
      const h = (pixelHeight * scaleY * pulse) / rasterScale;
      if (component.type === "LegacyScoreCounter") scoreBottom = y + h;
      if (component.followLegacyScore)
        accuracyBounds = { width: w, middle: y + h / 2 };
      const rotation = (coordinate(component.Rotation) * Math.PI) / 180;
      const cos = Math.cos(rotation);
      const sin = Math.sin(rotation);
      if (handleTop !== undefined) {
        const local = (px, py) => {
          const dx = px - x;
          const dy = py - y;
          return [
            (dx * cos + dy * sin) / (flipX ? -scaleX : scaleX) + ox * width,
            (dy * cos - dx * sin) / (flipY ? -scaleY : scaleY) + oy * height,
          ];
        };
        progressAreas.push({
          component,
          contains(px, py) {
            const [u, v] = local(px, py);
            return u >= 0 && u <= width && v >= handleTop && v <= height;
          },
          timeAt(px, py) {
            const [u] = local(px, py);
            return (
              model.map.first +
              (model.map.last - model.map.first) * clamp01(u / width)
            );
          },
        });
      }
      const dx = (0.5 - ox) * w * (flipX ? -1 : 1);
      const dy = (0.5 - oy) * h * (flipY ? -1 : 1);
      const centreX = x + dx * cos - dy * sin;
      const centreY = y + dx * sin + dy * cos;
      const relativeWidth =
        ["health", "progress"].includes(component.kind) &&
        (component.Width === undefined || component.Width <= 1) &&
        options.use_relative_size !== false;
      if (
        ay === 0 &&
        (ax === 1 || relativeWidth) &&
        !(component.legacy && component.kind === "health")
      ) {
        const bottom = centreY + (Math.abs(w * sin) + Math.abs(h * cos)) / 2;
        drawHud.topRightBottom = Math.max(
          drawHud.topRightBottom,
          bottom / reference,
        );
      }
      surface.draw(
        canvas,
        centreX - w / 2,
        centreY - h / 2,
        w,
        h,
        opacity,
        false,
        flipY,
        { rotation, flipX, tint },
      );
    }
  };
  drawHud.progressAt = (x, y) => {
    for (let i = progressAreas.length - 1; i >= 0; i--)
      if (progressAreas[i].contains(x, y)) return progressAreas[i].timeAt;
    return null;
  };
  drawHud.setProgressHover = (point, now) => {
    const hovered =
      point &&
      progressAreas.find(
        (area) =>
          area.component.type === "ArgonSongProgress" &&
          area.contains(...point),
      )?.component;
    if (hovered === hoveredProgress) return;
    if (hoveredProgress)
      progressMotions.set(hoveredProgress, {
        from: progressHeight(hoveredProgress, now),
        target: 10,
        start: now,
        duration: 800,
      });
    if (hovered)
      progressMotions.set(hovered, {
        from: progressHeight(hovered, now),
        target: 35,
        start: now,
        duration: 200,
      });
    hoveredProgress = hovered;
  };
  drawHud.progressAnimating = (now) => {
    for (const motion of progressMotions.values())
      if (now <= motion.start + motion.duration) return true;
    return false;
  };
  return drawHud;
}
