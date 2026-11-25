import { unzipSync } from "fflate";
import { JUDGEMENTS } from "./format.js";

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
      if (!value) continue;
      fields.set(key, value);
      if (key === "keys") mania.set(Number(value), fields);
    }
  }
  return {
    general: sections.get("general") || new Map(),
    fonts: sections.get("fonts") || new Map(),
    mania,
  };
}

function relativeAssets(files) {
  const entries = Object.entries(files).map(([path, bytes]) => [
    path.replace(/\\/g, "/"),
    bytes,
  ]);
  const ini = entries
    .filter(([path]) => /(?:^|\/)skin\.ini$/i.test(path))
    .sort(([a], [b]) => a.split("/").length - b.split("/").length)[0];
  if (!ini) throw new Error("皮肤压缩包缺少 skin.ini。");
  const [iniPath, config] = ini;
  const base = iniPath.slice(0, -"skin.ini".length);
  const images = new Map(
    entries
      .filter(
        ([path]) =>
          path.toLowerCase().startsWith(base.toLowerCase()) &&
          /\.png$/i.test(path),
      )
      .map(([path, bytes]) => [
        skinPath(path.slice(base.length)),
        () => new Blob([bytes], { type: "image/png" }),
      ]),
  );
  return { config, images };
}

function readImage(blob) {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("皮肤图片无法解码。"));
    img.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

export class Skin {
  constructor(config = {}, files = new Map(), label = "内置皮肤") {
    this.config = parseSkin(typeof config === "string" ? config : "");
    this.files = files;
    this.name = this.config.general.get("name") || label;
    this.sprites = new Map();
    this.fallback = null;
  }

  static async fromArchive(buffer, label) {
    const files = unzipSync(new Uint8Array(buffer), {
      filter: ({ name, originalSize }) =>
        /(?:\.png|(?:^|[/\\])skin\.ini)$/i.test(name) &&
        originalSize < 16 * 1024 * 1024,
    });
    const { config, images } = relativeAssets(files);
    return new Skin(new TextDecoder().decode(config), images, label);
  }

  static async fromLocal(files, base = "./__local/skin/") {
    if (!files.includes("skin.ini")) return new Skin();
    const url = (name) => `${base}${encodeURIComponent(name)}`;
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
    return new Skin(await response.text(), images);
  }

  async loadOwn(name) {
    if (!name || spriteName(name) === "none") return null;
    const key = spriteName(name);
    if (!this.sprites.has(key)) {
      const hd = this.files.has(`${key}@2x`);
      const read = this.files.get(hd ? `${key}@2x` : key);
      this.sprites.set(
        key,
        read
          ? Promise.resolve(read())
              .then(readImage)
              .then((image) => ({
                image,
                width: image.naturalWidth / (hd ? 2 : 1),
                height: image.naturalHeight / (hd ? 2 : 1),
              }))
              .catch((error) => {
                console.warn("皮肤贴图加载失败", this.name, key, error);
                return null;
              })
          : Promise.resolve(null),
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
    return (
      (await this.loadOwn(`${name}-0`)) ||
      (await this.loadOwn(name)) ||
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

  async stage(keys) {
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
    const spacing = list("ColumnSpacing");
    const widths = list("ColumnWidth");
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
    const position = number("ColumnStart", 136, 0, 850);
    let x = position;
    const columns = await Promise.all(
      Array.from({ length: keys }, async (_, index) => {
        const columnWidth = Math.min(
          150,
          Math.max(6, widths[index] || (keys > 9 ? 23 : 30)),
        );
        const left = x;
        x += columnWidth + (spacing[index] || 0);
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
    const [left, right, bottom, hint, stageLight, lightN, lightL, judgements] =
      await Promise.all([
        art("StageLeft", "mania-stage-left"),
        art("StageRight", "mania-stage-right"),
        animation("StageBottom", "mania-stage-bottom"),
        art("StageHint", "mania-stage-hint"),
        animation("StageLight", "mania-stage-light"),
        animation("LightingN", "lightingN"),
        animation("LightingL", "lightingL"),
        Promise.all(
          JUDGEMENTS.map((value) =>
            animation(`Hit${headNames[value]}`, `mania-hit${headNames[value]}`),
          ),
        ),
      ]);
    return {
      start: position,
      end,
      columns,
      left,
      right,
      bottom,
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
      noteHeightScale: number(
        "WidthForNoteHeightScale",
        Math.min(...columns.map((column) => column.width)),
      ),
      stageLightFrameRate: number("LightFramePerSecond", 60, 1, 120),
      judgements: new Map(JUDGEMENTS.map((value, i) => [value, judgements[i]])),
    };
  }
}
