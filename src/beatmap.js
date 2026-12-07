import { LocalizedError } from "./i18n.js";
import { unzipSync } from "fflate";
import SparkMD5 from "spark-md5";
import { upperBound } from "./format.js";
import { gameplaySound, soundFile, soundPath } from "./sound-assets.js";

const decoder = new TextDecoder();
const MAX_ENTRY = 96 * 1024 * 1024;
const MAX_SPEC = 8 * 1024 * 1024;
export const MAX_BEATMAP_PACKAGE = 256 * 1024 * 1024;
const MIXED_CASE = /\\/g;
const normalize = (path) => path.replace(MIXED_CASE, "/").toLowerCase();

function storyboardSample(line) {
  const sample = line.match(
    /^(?:Sample|5),\s*(-?\d+)\s*,\s*([0-4])\s*,\s*(?:"([^"]+)"|([^,]+))(?:,\s*(\d+))?\s*$/i,
  );
  if (!sample) return null;
  const [, time, layer, quoted, unquoted, volume = "100"] = sample;
  return {
    time: Number(time),
    layer: Number(layer),
    filename: soundPath(quoted || unquoted),
    volume: Number(volume),
  };
}

export function checksum(bytes) {
  return SparkMD5.ArrayBuffer.hash(bytes.slice().buffer);
}

export function parseBeatmap(source) {
  const metadata = {};
  const general = {};
  const difficulty = {};
  const fields = {
    Metadata: metadata,
    General: general,
    Difficulty: difficulty,
  };
  const rawNotes = [];
  const timing = [];
  const storyboardSounds = [];
  const breaks = [];
  let background = "";
  let section = "";
  for (const text of source.split(/\r?\n/)) {
    const line = text.trim();
    if (!line || line.startsWith("//")) continue;
    if (line.startsWith("[")) {
      section = line.slice(1, -1);
    } else if (fields[section]) {
      const colon = line.indexOf(":");
      if (colon !== -1)
        fields[section][line.slice(0, colon)] = line.slice(colon + 1).trim();
    } else if (section === "Events") {
      const sample = storyboardSample(line);
      if (sample) storyboardSounds.push(sample);
      const rest = /^(?:2|Break),\s*(-?\d+)\s*,\s*(-?\d+)\s*$/i.exec(line);
      if (rest && Number(rest[2]) > Number(rest[1]))
        breaks.push({ start: Number(rest[1]), end: Number(rest[2]) });
      if (!background) {
        const match = line.match(
          /^(?:0|Background),\s*\d+\s*,\s*(?:"([^"]+)"|([^,]+))/i,
        );
        if (match) background = (match[1] || match[2]).trim();
      }
    } else if (section === "TimingPoints") {
      const [
        time,
        beatLength,
        meter,
        bank = 0,
        sampleIndex = 0,
        volume,
        uninherited = 1,
        effects = 0,
      ] = line.split(",").map(Number);
      if (Number.isFinite(time)) {
        timing.push({
          time,
          beatLength,
          meter: Math.max(1, meter || 4),
          uninherited: Boolean(uninherited),
          effects,
          bank,
          sampleIndex,
          volume,
        });
      }
    } else if (section === "HitObjects") {
      rawNotes.push(line.split(","));
    }
  }

  const keys = Math.round(Number(difficulty.CircleSize));
  if (Number(general.Mode) !== 3 || !(keys >= 1 && keys <= 18)) {
    throw new LocalizedError("当前预览支持原生 osu!mania 谱面。");
  }
  const notes = rawNotes
    .map(([x, , start, type, sound, ...params], id) => {
      const time = Number(start);
      const column = Math.min(
        keys - 1,
        Math.max(0, Math.floor((Number(x) * keys) / 512)),
      );
      const fields = params.join(",").split(":");
      const tail =
        Number(type) & 128 && params.length ? Number(fields.shift()) : time;
      const [normal, addition, index, volume, ...filename] = fields;
      return {
        id,
        column,
        time,
        end: Math.max(time, tail),
        isHold: Boolean(Number(type) & 128),
        sample: {
          flags: Number(sound) || 0,
          normal: Number(normal) || 0,
          addition: Number(addition) || 0,
          index: Number(index) || 0,
          volume: Number(volume) || 0,
          filename: soundPath(filename.join(":")),
        },
      };
    })
    .filter(({ column, time, end }) =>
      [column, time, end].every(Number.isFinite),
    )
    .sort((a, b) => a.time - b.time);
  if (!notes.length) throw new LocalizedError("谱面没有有效的音符。");
  timing.sort(
    (a, b) => a.time - b.time || Number(b.uninherited) - Number(a.uninherited),
  );
  return {
    keys,
    notes,
    timing,
    storyboardSounds,
    breaks: breaks.sort((a, b) => a.start - b.start),
    sliderTickRate: Number(difficulty.SliderTickRate || 1),
    sampleBank: general.SampleSet?.toLowerCase(),
    sampleVolume:
      general.SampleVolume === undefined ? 100 : Number(general.SampleVolume),
    background,
    audio: general.AudioFilename,
    metadata,
    od: Number(difficulty.OverallDifficulty || 5),
    hp: Number(difficulty.HPDrainRate || 5),
    ar: Number(difficulty.ApproachRate ?? difficulty.OverallDifficulty ?? 5),
    first: notes[0].time,
    last: notes.reduce((max, note) => Math.max(max, note.end), notes[0].end),
  };
}

const isMap = ({ name, originalSize }) =>
  /\.osu$/i.test(name) && originalSize <= MAX_SPEC;
const isStoryboard = ({ name, originalSize }) =>
  /\.osb$/i.test(name) && originalSize <= MAX_SPEC;

function selectMap(maps, hash) {
  const names = Object.keys(maps);
  const name = names.find((entry) => checksum(maps[entry]) === hash);
  if (!name)
    throw new LocalizedError(
      names.length
        ? "谱面 MD5 不一致。请导入录制时使用的原谱文件夹。"
        : "所选谱面没有可读取的 .osu 文件。",
    );
  return { name, hash, map: parseBeatmap(decoder.decode(maps[name])) };
}

function beatmapMedia({ name, hash, map }, storyboards, sameDirectory = false) {
  const directory = normalize(name).split("/").slice(0, -1).join("/");
  const candidates = (asset) =>
    asset
      ? [
          directory ? `${directory}/${normalize(asset)}` : normalize(asset),
          ...(directory && !sameDirectory ? [normalize(asset)] : []),
        ]
      : [];
  const audioPaths = candidates(map.audio);
  const backgroundPaths = candidates(map.background);
  const paths = [...audioPaths, ...backgroundPaths];
  const storyboardName = Object.keys(storyboards).find((entry) => {
    const parts = normalize(entry).split("/");
    const basename = parts.pop().replace(/\.osb$/, "");
    const atBeatmap =
      parts.join("/") === directory || (!sameDirectory && !parts.length);
    return (
      atBeatmap &&
      basename ===
        soundPath(
          `${map.metadata.Artist} - ${map.metadata.Title} (${map.metadata.Creator})`,
        )
    );
  });
  if (storyboardName) {
    let inEvents = false;
    for (const line of decoder
      .decode(storyboards[storyboardName])
      .split(/\r?\n/)) {
      if (line.startsWith("[")) inEvents = line.trim() === "[Events]";
      else if (inEvents) {
        const sample = storyboardSample(line.trim());
        if (sample) map.storyboardSounds.push(sample);
      }
    }
  }
  const namedSounds = new Set();
  for (const { filename } of [
    ...map.notes.map((note) => note.sample),
    ...map.storyboardSounds,
  ]) {
    for (const path of candidates(filename))
      namedSounds.add(path.replace(soundFile, ""));
  }
  function isSound(entry) {
    const slash = entry.lastIndexOf("/");
    const basename = entry.slice(slash + 1).replace(soundFile, "");
    return (
      soundFile.test(entry) &&
      (namedSounds.has(entry.replace(soundFile, "")) ||
        ((!sameDirectory || entry.slice(0, Math.max(0, slash)) === directory) &&
          gameplaySound.test(basename)))
    );
  }
  return {
    filter: ({ name, originalSize }) =>
      paths.includes(normalize(name))
        ? originalSize <= MAX_ENTRY
        : originalSize <= 16 * 1024 * 1024 && isSound(normalize(name)),
    resolve(files) {
      const resolved = new Map(
        Object.entries(files).map(([entry, data]) => [normalize(entry), data]),
      );
      const lookup = (names) =>
        names.map((name) => resolved.get(name)).find(Boolean);
      const sounds = new Map();
      for (const [entry, data] of resolved) {
        if (isSound(entry)) sounds.set(entry, () => new Blob([data]));
      }
      if (directory) {
        for (const entry of resolved.keys()) {
          if (sounds.has(entry) && entry.startsWith(`${directory}/`))
            sounds.set(entry.slice(directory.length + 1), sounds.get(entry));
        }
      }
      return {
        map,
        hash,
        audio: lookup(audioPaths),
        background: lookup(backgroundPaths),
        sounds,
      };
    },
  };
}

export function readBeatmapArchive(bytes, expectedHash) {
  const selected = selectMap(unzipSync(bytes, { filter: isMap }), expectedHash);
  const media = beatmapMedia(
    selected,
    unzipSync(bytes, { filter: isStoryboard }),
  );
  return media.resolve(unzipSync(bytes, { filter: media.filter }));
}

function folderReader(files) {
  const entries = files.map((file) => ({
    file,
    name: file.webkitRelativePath?.replace(/^[^/]+\//, "") || file.name,
    originalSize: file.size,
  }));
  let total = 0;
  async function read(filter) {
    const matching = entries.filter(filter);
    total += matching.reduce((sum, entry) => sum + entry.originalSize, 0);
    if (total > MAX_BEATMAP_PACKAGE)
      throw new LocalizedError(
        "谱面文件超过 256 MiB。请选择单首歌曲的文件夹。",
      );
    return Object.fromEntries(
      await Promise.all(
        matching.map(async ({ name, file }) => [
          name,
          new Uint8Array(await file.arrayBuffer()),
        ]),
      ),
    );
  }
  return read;
}

export async function readBeatmapFolder(files, expectedHash) {
  const read = folderReader(files);
  const selected = selectMap(await read(isMap), expectedHash);
  const media = beatmapMedia(selected, await read(isStoryboard));
  return media.resolve(await read(media.filter));
}

export async function openAutoplayBeatmaps({ archive, files }) {
  let read;
  if (archive) {
    if (archive.size > MAX_BEATMAP_PACKAGE)
      throw new LocalizedError("谱面包超过 256 MiB。");
    const bytes = new Uint8Array(await archive.arrayBuffer());
    let total = 0;
    read = (filter) =>
      unzipSync(bytes, {
        filter(entry) {
          if (!filter(entry)) return false;
          total += entry.originalSize;
          if (total > MAX_BEATMAP_PACKAGE)
            throw new LocalizedError(
              "谱面文件超过 256 MiB。请选择单首歌曲的文件夹。",
            );
          return true;
        },
      });
  } else {
    read = folderReader(files);
  }
  const difficulties = [];
  let firstError;
  for (const [name, bytes] of Object.entries(await read(isMap))) {
    try {
      const map = parseBeatmap(decoder.decode(bytes));
      difficulties.push({ name, map, hash: checksum(bytes) });
    } catch (error) {
      if (!(error instanceof LocalizedError)) throw error;
      firstError ||= error;
    }
  }
  if (!difficulties.length)
    throw firstError || new LocalizedError("所选谱面没有可读取的 .osu 文件。");
  return {
    difficulties,
    async read(selected) {
      const media = beatmapMedia(selected, await read(isStoryboard), true);
      return media.resolve(await read(media.filter));
    },
  };
}

export function makeScrollMap(map) {
  const bpmDurations = new Map();
  const tempo = map.timing.filter(
    (point) =>
      point.uninherited &&
      Number.isFinite(point.beatLength) &&
      point.beatLength !== 0,
  );
  tempo.forEach((point, index) => {
    if (point.beatLength < 0) return;
    const next = tempo[index + 1];
    const duration = Math.max(
      0,
      Math.min(next ? next.time : map.last, map.last) -
        Math.max(point.time, map.first),
    );
    bpmDurations.set(
      point.beatLength,
      (bpmDurations.get(point.beatLength) || 0) + duration,
    );
  });
  const reference = [...bpmDurations].sort((a, b) => b[1] - a[1])[0];
  const baseBeat = reference ? reference[0] : 500;
  // Stable uses a leading inherited point as the initial beat length when
  // it precedes the first red line. Its negative value reverses the intro.
  const first = map.timing[0];
  let beat =
    first?.beatLength < 0 ? first.beatLength : tempo[0]?.beatLength || baseBeat;
  const limit = (speed) => Math.max(-1_000_000, Math.min(1_000_000, speed));
  const initialSpeed = limit(baseBeat / beat);
  let multiplier = 1;
  const segments = [];
  let reverse = initialSpeed < 0;
  for (const point of map.timing) {
    const previous = segments[segments.length - 1];
    const position = previous
      ? previous.position + (point.time - previous.time) * previous.speed
      : point.time * initialSpeed;
    if (
      point.uninherited &&
      Number.isFinite(point.beatLength) &&
      point.beatLength !== 0
    ) {
      beat = point.beatLength;
      multiplier = 1;
    } else if (!point.uninherited) {
      multiplier =
        point.beatLength < 0
          ? Math.max(0.01, Math.min(10, -100 / point.beatLength))
          : 1;
    }
    // Subnormal red lines can jump several screens in one millisecond.
    // Bound their displacement rate so later sections still retain subpixel precision.
    const speed = limit((baseBeat / beat) * multiplier);
    reverse ||= speed < 0;
    segments.push({
      time: point.time,
      position,
      speed,
    });
  }
  // Extrapolate the opening BPM with its same-offset SV during the lead-in.
  // Keep the signed lead-in for maps that deliberately start with a green line.
  const opening = first?.uninherited
    ? segments[upperBound(segments, first.time, (point) => point.time) - 1]
    : null;
  const bars = [];
  tempo.forEach((point, index) => {
    if (point.beatLength < 0) return;
    const next = tempo[index + 1];
    const stop = next ? Math.min(next.time - 0.5, map.last) : map.last;
    const interval = point.beatLength * point.meter;
    if (interval < 5 || !Number.isFinite(interval)) return;
    const initial = point.time + (point.effects & 8 ? interval : 0);
    const start =
      initial +
      Math.max(0, Math.ceil((map.first - 6000 - initial) / interval)) *
        interval;
    for (
      let time = start;
      time <= stop && bars.length < 25000;
      time += interval
    ) {
      bars.push(time);
    }
  });
  return {
    bars,
    reverse,
    baseBeat,
    position(time) {
      const index = upperBound(segments, time, (point) => point.time) - 1;
      const segment = segments[index] || opening;
      return segment
        ? segment.position + (time - segment.time) * segment.speed
        : time * initialSpeed;
    },
  };
}
