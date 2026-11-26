import { unzipSync } from "fflate";
import SparkMD5 from "spark-md5";
import { upperBound } from "./format.js";
import { gameplaySound, soundFile, soundPath } from "./sound-assets.js";

const decoder = new TextDecoder();
const MAX_ENTRY = 96 * 1024 * 1024;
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
    throw new Error("当前预览支持原生 osu!mania 谱面。");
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
  if (!notes.length) throw new Error("谱面没有有效的音符。");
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
    first: notes[0].time,
    last: notes.reduce((max, note) => Math.max(max, note.end), notes[0].end),
  };
}

export function readBeatmapArchive(bytes, expectedHash) {
  const maps = unzipSync(bytes, {
    filter: ({ name, originalSize }) =>
      /\.osu$/i.test(name) && originalSize <= 8 * 1024 * 1024,
  });
  const name = Object.keys(maps).find(
    (entry) => checksum(maps[entry]) === expectedHash,
  );
  if (!name)
    throw new Error(
      "这个 .osz 中没有与回放 MD5 匹配的难度。请选择录制回放时使用的谱面版本。",
    );
  const map = parseBeatmap(decoder.decode(maps[name]));
  const directory = normalize(name).split("/").slice(0, -1).join("/");
  const candidates = (asset) =>
    asset
      ? [
          directory ? `${directory}/${normalize(asset)}` : normalize(asset),
          normalize(asset),
        ]
      : [];
  const audioPaths = candidates(map.audio);
  const backgroundPaths = candidates(map.background);
  const paths = [...audioPaths, ...backgroundPaths];
  const storyboards = unzipSync(bytes, {
    filter: ({ name, originalSize }) =>
      /\.osb$/i.test(name) && originalSize <= 8 * 1024 * 1024,
  });
  const storyboardName = Object.keys(storyboards).find((entry) => {
    const parts = normalize(entry).split("/");
    const basename = parts.pop().replace(/\.osb$/, "");
    const atBeatmap = parts.join("/") === directory || parts.length === 0;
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
    const basename = entry
      .slice(entry.lastIndexOf("/") + 1)
      .replace(soundFile, "");
    return (
      soundFile.test(entry) &&
      (namedSounds.has(entry.replace(soundFile, "")) ||
        gameplaySound.test(basename))
    );
  }
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) =>
      paths.includes(normalize(name))
        ? originalSize <= MAX_ENTRY
        : originalSize <= 16 * 1024 * 1024 && isSound(normalize(name)),
  });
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
    audio: lookup(audioPaths),
    background: lookup(backgroundPaths),
    sounds,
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
