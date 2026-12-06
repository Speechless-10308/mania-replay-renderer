import { LocalizedError, t } from "./i18n.js";
import { unzipSync } from "fflate";
import { JUDGEMENTS } from "./format.js";
import { soundFile, soundPath } from "./sound-assets.js";
import { lazerSkinFile, parseLazerSkin } from "./lazer-skin.js";
import { argonStage } from "./argon-stage.js";
import { trianglesStage } from "./triangles-stage.js";
import { builtinSkinImages } from "./lazer-builtins.js";

const skinPath = (value) =>
  value
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/)+/, "")
    .replace(/\.png$/i, "")
    .toLowerCase();
const spriteName = (name) => skinPath(name).replace(/@2x$/, "");
const hidden = { width: 1, height: 1, image: null };
let classicLazerAssets;
const headNames = {
  320: "300g",
  300: "300",
  200: "200",
  100: "100",
  50: "50",
  0: "0",
};

export function parseSkin(text) {
  const sections = new Map();
  const mania = new Map();
  let fields = new Map();
  for (const input of text.split(/\r?\n/)) {
    const line = input.trim();
    if (!line || line.startsWith("//")) continue;
    if (line.startsWith("[")) {
      const name = line.slice(1, -1).toLowerCase();
      fields = new Map();
      if (name !== "mania") sections.set(name, fields);
    } else {
      const separator = line.indexOf(":");
      if (separator < 0) continue;
      const key = line.slice(0, separator).trim().toLowerCase();
      const value = line
        .slice(separator + 1)
        .split("//")[0]
        .trim();
      // Stable reads the first definition of a field within each section.
      if (fields.has(key)) continue;
      fields.set(key, value);
      if (key === "keys" && value) mania.set(Number(value), fields);
    }
  }
  return {
    general: sections.get("general") || new Map(),
    fonts: sections.get("fonts") || new Map(),
    mania,
  };
}

const MAX_SKIN_FILE = 16 * 1024 * 1024;
export const MAX_SKIN_PACKAGE = 128 * 1024 * 1024;
const isSkinAsset = (name) =>
  /(?:\.png|(?:^|[/\\])skin\.ini)$/i.test(name) ||
  soundFile.test(name) ||
  lazerSkinFile.test(name);

export function skinFolderAssets(files) {
  const entries = files
    .map((data) => ({ path: data.webkitRelativePath || data.name, data }))
    .filter(({ path, data }) => isSkinAsset(path) && data.size < MAX_SKIN_FILE);
  if (entries.reduce((sum, { data }) => sum + data.size, 0) > MAX_SKIN_PACKAGE)
    throw new LocalizedError("皮肤文件超过 128 MiB。请选择单个皮肤的文件夹。");
  return entries;
}

function relativeAssets(files) {
  const entries = files.map(([path, data]) => [path.replace(/\\/g, "/"), data]);
  const ini = entries
    .filter(([path]) => /(?:^|\/)skin\.ini$/i.test(path))
    .sort(([a], [b]) => a.split("/").length - b.split("/").length)[0];
  const info = entries
    .filter(([path]) => /(?:^|\/)skininfo\.json$/i.test(path))
    .sort(([a], [b]) => a.split("/").length - b.split("/").length)[0];
  const hud = entries
    .filter(([path]) => /(?:^|\/)mainhudcomponents\.json$/i.test(path))
    .sort(([a], [b]) => a.split("/").length - b.split("/").length)[0];
  if (!ini && !info && !hud)
    throw new LocalizedError("所选皮肤缺少 skin.ini。");
  const root = (info || ini || hud)[0];
  const base = root.slice(0, root.lastIndexOf("/") + 1);
  const find = (file) =>
    entries.find(
      ([path]) => path.toLowerCase() === (base + file).toLowerCase(),
    )?.[1];
  const config = find("skin.ini");
  const blob = (data, type) =>
    data instanceof Blob ? data : new Blob([data], { type });
  const images = new Map(
    entries
      .filter(
        ([path]) =>
          path.toLowerCase().startsWith(base.toLowerCase()) &&
          /\.png$/i.test(path),
      )
      .map(([path, data]) => [
        skinPath(path.slice(base.length)),
        () => blob(data, "image/png"),
      ]),
  );
  const sounds = new Map(
    entries
      .filter(
        ([path]) =>
          path.toLowerCase().startsWith(base.toLowerCase()) &&
          soundFile.test(path),
      )
      .map(([path, data]) => [
        soundPath(path.slice(base.length)),
        () => blob(data),
      ]),
  );
  return {
    config,
    images,
    sounds,
    info: find("skininfo.json"),
    hud: find("mainhudcomponents.json"),
  };
}

function readImage(blob) {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new LocalizedError("皮肤图片无法解码。"));
    img.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

function readSkinBitmap(blob) {
  return typeof createImageBitmap === "function"
    ? createImageBitmap(blob, { premultiplyAlpha: "premultiply" }).catch(() =>
        readImage(blob),
      )
    : readImage(blob);
}

export class Skin {
  constructor(
    config = {},
    files = new Map(),
    label = "内置皮肤",
    sounds = new Map(),
    lazer = null,
  ) {
    this.config = parseSkin(typeof config === "string" ? config : "");
    const theme = lazer?.theme;
    this.files = new Map();
    const builtin =
      theme === "classic"
        ? ["classic"]
        : theme === "retro"
          ? ["classic", "retro"]
          : [];
    for (const preset of builtin) {
      if (preset === "retro") {
        for (const key of this.files.keys())
          if (key.startsWith("scorebar-")) this.files.delete(key);
      }
      for (const name of builtinSkinImages[preset]) {
        const key = skinPath(name);
        if (!key.endsWith("@2x")) this.files.delete(`${key}@2x`);
        this.files.set(key, async () => {
          const base = import.meta.env?.BASE_URL || "./";
          return (await fetch(`${base}lazer-hud/${preset}/${name}`)).blob();
        });
      }
    }
    for (const [key, read] of files) {
      if (!key.endsWith("@2x") && !files.has(`${key}@2x`))
        this.files.delete(`${key}@2x`);
      this.files.set(key, read);
    }
    if (theme === "retro") {
      for (const key of ["scoreoverlap", "combooverlap"])
        if (!this.config.fonts.has(key)) this.config.fonts.set(key, "3");
    }
    this.sounds = sounds;
    this.name = lazer?.name || this.config.general.get("name") || label;
    this.lazer = lazer;
    this.format = lazer ? "lazer" : "stable";
    this.sprites = new Map();
    this.fallback = null;
  }

  static async fromArchive(buffer, label) {
    const files = unzipSync(new Uint8Array(buffer), {
      filter: ({ name, originalSize }) =>
        isSkinAsset(name) && originalSize < MAX_SKIN_FILE,
    });
    const { config, images, sounds, info, hud } = relativeAssets(
      Object.entries(files),
    );
    const decode = (data) => (data ? new TextDecoder().decode(data) : "");
    return new Skin(
      decode(config),
      images,
      label,
      sounds,
      parseLazerSkin(decode(info), decode(hud)),
    );
  }

  static async fromFolder(entries, label) {
    const { config, images, sounds, info, hud } = relativeAssets(
      entries.map(({ path, data }) => [path, data]),
    );
    const [text, metadata, layout] = await Promise.all([
      config?.text(),
      info?.text(),
      hud?.text(),
    ]);
    return new Skin(
      text,
      images,
      label,
      sounds,
      parseLazerSkin(metadata, layout),
    );
  }

  static async fromLocal(files, base = "./__local/skin/") {
    if (!files.includes("skin.ini")) return new Skin();
    const url = (name) =>
      base +
      name
        .split("/")
        .map((part) => encodeURIComponent(part).replace(/%40/g, "@"))
        .join("/");
    const response = await fetch(url("skin.ini"));
    if (!response.ok) return new Skin();
    const images = new Map(
      files
        .filter((name) => /\.png$/i.test(name))
        .map((name) => [
          skinPath(name),
          async () => (await fetch(url(name))).blob(),
        ]),
    );
    const sounds = new Map(
      files
        .filter((name) => soundFile.test(name))
        .map((name) => [
          soundPath(name),
          async () => {
            const response = await fetch(url(name));
            if (!response.ok)
              throw new LocalizedError("皮肤音效无法读取。 {name}", { name });
            return response.blob();
          },
        ]),
    );
    return new Skin(await response.text(), images, undefined, sounds);
  }

  spriteSource(key, decode = readImage) {
    const hd = this.files.has(`${key}@2x`);
    const read = this.files.get(hd ? `${key}@2x` : key);
    if (!read) return null;
    const scale = hd ? 2 : 1;
    return () =>
      Promise.resolve()
        .then(read)
        .then(decode)
        .then((image) => ({
          image,
          width: (image.naturalWidth ?? image.width) / scale,
          height: (image.naturalHeight ?? image.height) / scale,
        }))
        .catch((error) => {
          console.warn(t("皮肤贴图加载失败"), this.name, key, error);
          return null;
        });
  }

  async loadOwn(name) {
    if (!name || spriteName(name) === "none") return null;
    const key = spriteName(name);
    if (!this.sprites.has(key)) {
      this.sprites.set(
        key,
        this.spriteSource(key)?.() || Promise.resolve(null),
      );
    }
    return this.sprites.get(key);
  }

  async load(name) {
    if (!name || spriteName(name) === "none") return null;
    return (
      (await this.loadOwn(name)) || (this.fallback && this.fallback.load(name))
    );
  }

  // SkinManager.AllSources puts Classic behind every imported legacy skin.
  lazerAssetView(profile) {
    if (
      profile !== "lazer" ||
      (this.format !== "stable" &&
        this.lazer?.theme !== "legacy" &&
        this.lazer?.theme !== "retro")
    )
      return this;
    const view = Object.create(this);
    view.fallback = classicLazerAssets ||= new Skin(
      "",
      new Map(),
      "osu! classic",
      new Map(),
      { theme: "classic" },
    );
    return view;
  }

  async ownAnimation(name) {
    const frames = [];
    for (let i = 0; i < 240; i++) {
      const frame = await this.loadOwn(`${spriteName(name)}-${i}`);
      if (!frame) break;
      frames.push(frame);
    }
    if (frames.length) return frames;
    const plain = await this.loadOwn(name);
    return plain ? [plain] : [];
  }

  async animation(name) {
    if (!name || spriteName(name) === "none") return [];
    const frames = await this.ownAnimation(name);
    return frames.length || !this.fallback
      ? frames
      : this.fallback.animation(name);
  }

  async maniaRankingSprite(result) {
    const name = `mania-hit${headNames[result]}`;
    const image = await this.loadOwn(name);
    // A one-pixel static sprite can reserve the result label for ranking-panel artwork.
    if (image && image.width <= 1 && image.height <= 1) return image;
    return (
      (await this.loadOwn(`${name}-0`)) ||
      image ||
      (this.fallback && this.fallback.maniaRankingSprite(result))
    );
  }

  async menuCursor() {
    const body = await this.loadOwn("cursor");
    if (!body) return this.fallback ? this.fallback.menuCursor() : null;
    return {
      body,
      middle: await this.loadOwn("cursormiddle"),
      centered: this.config.general.get("cursorcentre") !== "0",
    };
  }

  ownAnimationSources(name) {
    const key = spriteName(name);
    if (key === "none") return [];
    const frames = [];
    for (let i = 0; ; i++) {
      const read = this.spriteSource(`${key}-${i}`, readSkinBitmap);
      if (!read) break;
      frames.push(read);
    }
    if (frames.length) return frames;
    const still = this.spriteSource(key, readSkinBitmap);
    return still ? [still] : [];
  }

  stageBottom(name) {
    const key = spriteName(name);
    if (key === "none") return [];
    const frames = this.ownAnimationSources(key);
    if (frames.length) return frames;
    if (key !== "mania-stage-bottom")
      return this.stageBottom("mania-stage-bottom");
    return this.fallback?.stageBottom(key) || [];
  }

  async stage(keys, viewportWidth = Infinity, profile = this.format) {
    const fields = this.config.mania.get(keys) || new Map();
    const get = (key, fallback) => fields.get(key.toLowerCase()) || fallback;
    const art = async (key, fallback) => {
      const name = get(key, fallback);
      if (spriteName(name) === "none") return hidden;
      return (await this.loadOwn(name)) || (await this.load(fallback));
    };
    const animation = async (key, fallback) => {
      const name = get(key, fallback);
      if (spriteName(name) === "none") return [hidden];
      const frames = await this.ownAnimation(name);
      return frames.length ? frames : this.animation(fallback);
    };
    const lighting = async (key, fallback) => {
      const name = fields.get(key.toLowerCase());
      if (!name) return this.animation(fallback);
      const sprite = spriteName(name);
      if (sprite === "none" || sprite === "null") return [];
      const frames = await this.ownAnimation(name);
      // An unresolved lighting override may use the skin's conventional file,
      // but it must not introduce a light from the bundled skin.
      return frames.length || sprite === spriteName(fallback)
        ? frames
        : this.ownAnimation(fallback);
    };
    const number = (key, fallback, min = 0, max = 480) => {
      const value = Number(get(key, fallback));
      return Number.isFinite(value)
        ? Math.max(min, Math.min(max, value))
        : fallback;
    };
    const list = (key) =>
      String(get(key, ""))
        .split(",")
        .map((value) => (value.trim() === "" ? NaN : Number(value)));
    const rawWidths = list("ColumnWidth");
    const rawSpacing = list("ColumnSpacing");
    const widths = Array.from({ length: keys }, (_, index) =>
      Number.isFinite(rawWidths[index])
        ? Math.max(5, Math.min(100, rawWidths[index]))
        : keys > 9
          ? 23
          : 30,
    );
    const spacing = widths
      .slice(1)
      .map((width, index) =>
        Math.max(
          -width,
          Number.isFinite(rawSpacing[index]) ? rawSpacing[index] : 0,
        ),
      );
    const markerWidths = list("ColumnLineWidth");
    const holdLightWidths = list("LightingLWidth");
    const tapLightWidths = list("LightingNWidth");
    const legacyFlips = (index, suffix) =>
      Boolean(
        number(
          `NoteFlipWhenUpsideDown${index}${suffix}`,
          number(
            `NoteFlipWhenUpsideDown${index}`,
            number("NoteFlipWhenUpsideDown", 1),
          ),
        ),
      );
    const channels = (key) => {
      const parts = list(key).slice(0, 4);
      if (parts.length < 3 || parts.some((value) => !Number.isFinite(value)))
        return null;
      if (parts.length === 3) parts.push(255);
      return parts.map((part) => Math.max(0, Math.min(255, part)));
    };
    const color = (key, fallback) => {
      const parts = channels(key);
      if (!parts) return fallback;
      const [r, g, b, a] = parts;
      return `rgba(${r},${g},${b},${a / 255})`;
    };
    const width =
      widths.reduce((total, value) => total + value, 0) +
      spacing.reduce((total, value) => total + value, 0);
    const centered = profile === "lazer" && Number.isFinite(viewportWidth);
    const start = centered
      ? Math.max(0, (viewportWidth - width) / 2)
      : number("ColumnStart", 136, -Infinity, Infinity);
    const rightMargin = centered
      ? 0
      : number("ColumnRight", 19, -Infinity, Infinity);
    const position = Math.min(start, viewportWidth - rightMargin);
    // The right margin shrinks both lanes and gaps when the stage would overflow.
    const available =
      viewportWidth - position - Math.min(rightMargin, viewportWidth - start);
    const horizontalScale = Math.max(0, Math.min(1, available / width));
    let x = position;
    const columns = await Promise.all(
      Array.from({ length: keys }, async (_, index) => {
        const columnWidth = widths[index] * horizontalScale;
        const left = x;
        x += columnWidth + (spacing[index] || 0) * horizontalScale;
        const theme =
          keys % 2 && index === (keys - 1) / 2
            ? "S"
            : Math.min(index, keys - 1 - index) % 2
              ? "2"
              : "1";
        const noteName = `mania-note${theme}`;
        const keyName = `mania-key${theme}`;
        const [note, head, body, tail, key, pressed] = await Promise.all([
          animation(`NoteImage${index}`, noteName),
          animation(`NoteImage${index}H`, `${noteName}H`),
          animation(`NoteImage${index}L`, `${noteName}L`),
          animation(`NoteImage${index}T`, `${noteName}T`),
          art(`KeyImage${index}`, keyName),
          art(`KeyImage${index}D`, `${keyName}D`),
        ]);
        return {
          left,
          width: columnWidth,
          note,
          head: head.length ? head : note,
          body,
          tail: tail.length ? tail : head.length ? head : note,
          key,
          pressed,
          markerWidth: Number.isFinite(markerWidths[index])
            ? markerWidths[index]
            : 1,
          holdLightWidth: holdLightWidths[index] || columnWidth * 3.4,
          tapLightWidth: tapLightWidths[index] || columnWidth * 3.4,
          backdrop: color(`Colour${index + 1}`, "#000000"),
          glow: channels(`ColourLight${index + 1}`),
          bodyStyle: number(
            `NoteBodyStyle${index}`,
            number("NoteBodyStyle", 3, 0, 4),
            0,
            4,
          ),
          flipKey: Boolean(
            number(
              `KeyFlipWhenUpsideDown${index}`,
              number("KeyFlipWhenUpsideDown", 1),
            ),
          ),
          flipPressed: Boolean(
            number(
              `KeyFlipWhenUpsideDown${index}D`,
              number(
                `KeyFlipWhenUpsideDown${index}`,
                number("KeyFlipWhenUpsideDown", 1),
              ),
            ),
          ),
          flipNote: legacyFlips(index, ""),
          flipHead: legacyFlips(index, "H"),
          flipBody: legacyFlips(index, "L"),
          flipTail: legacyFlips(index, "T"),
          tint:
            theme === "2" ? "#f18ab6" : theme === "S" ? "#79dbcb" : "#e3edf4",
        };
      }),
    );
    const end =
      columns[columns.length - 1].left + columns[columns.length - 1].width;
    const [left, right, hint, stageLight, lightN, lightL, judgements] =
      await Promise.all([
        art("StageLeft", "mania-stage-left"),
        art("StageRight", "mania-stage-right"),
        art("StageHint", "mania-stage-hint"),
        lighting("StageLight", "mania-stage-light"),
        lighting("LightingN", "lightingN"),
        lighting("LightingL", "lightingL"),
        Promise.all(
          JUDGEMENTS.map((value) =>
            animation(`Hit${headNames[value]}`, `mania-hit${headNames[value]}`),
          ),
        ),
      ]);
    const stage = {
      start: position,
      end,
      columns,
      lazerLegacy: profile === "lazer" && !this.lazer?.argon,
      left,
      right,
      bottom: this.stageBottom(get("StageBottom", "mania-stage-bottom")),
      hint,
      stageLight,
      lightN,
      lightL,
      hit: number("HitPosition", 402),
      judgementY: number("ScorePosition", 325, -960, 960),
      comboY: number("ComboPosition", 111, -960, 960),
      comboHoldColor: channels("ColourHold") || [255, 191, 51, 255],
      comboBreakColor: channels("ColourBreak") || [255, 0, 0, 255],
      comboBurstStyle:
        {
          0: "left",
          1: "right",
          2: "both",
          left: "left",
          right: "right",
          both: "both",
        }[get("ComboBurstStyle", "right").toLowerCase()] || "right",
      lightY: number("LightPosition", 413, -960, 960),
      upsideDown: Boolean(number("UpsideDown", 0)),
      keysUnderNotes: Boolean(number("KeysUnderNotes", 0)),
      lineWidth: number("BarlineHeight", 1),
      judgementLine: Boolean(number("JudgementLine", 0)),
      lastLineWidth: Number.isFinite(markerWidths[keys])
        ? markerWidths[keys]
        : markerWidths[keys - 1] === 0
          ? 0
          : 0.8,
      separator: color("ColourColumnLine", "#bcc9d4"),
      barline: color("ColourBarline", "#d3deebbc"),
      hitLine: color("ColourJudgementLine", "#ffffff"),
      noteHeightScale:
        number("WidthForNoteHeightScale", Math.min(...widths)) *
        horizontalScale,
      stageLightFrameRate: number("LightFramePerSecond", 60, 1, 120),
      judgements: new Map(JUDGEMENTS.map((value, i) => [value, judgements[i]])),
    };
    if (!fields.size) {
      if (this.lazer?.argon)
        return argonStage(stage, viewportWidth, this.lazer.argonPro);
      if (this.lazer?.theme === "triangles")
        return trianglesStage(stage, viewportWidth);
    }
    return stage;
  }
}
