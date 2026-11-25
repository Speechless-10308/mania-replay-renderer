import { unzipSync } from "fflate";
import SparkMD5 from "spark-md5";
import { upperBound } from "./format.js";

const decoder = new TextDecoder();
const MAX_ENTRY = 96 * 1024 * 1024;
const MIXED_CASE = /\\/g;
const normalize = (path) => path.replace(MIXED_CASE, "/").toLowerCase();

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
    } else if (section === "Events" && !background) {
      const match = line.match(
        /^(?:0|Background),\s*\d+\s*,\s*(?:"([^"]+)"|([^,]+))/i,
      );
      if (match) background = (match[1] || match[2]).trim();
    } else if (section === "TimingPoints") {
      const [time, beatLength, meter, , , , uninherited = 1, effects = 0] = line
        .split(",")
        .map(Number);
      if (
        Number.isFinite(time) &&
        Number.isFinite(beatLength) &&
        beatLength !== 0
      ) {
        timing.push({
          time,
          beatLength,
          meter: Math.max(1, meter || 4),
          uninherited: Boolean(uninherited),
          effects,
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
    .map(([x, , start, type, , params], id) => {
      const time = Number(start);
      const column = Math.min(
        keys - 1,
        Math.max(0, Math.floor((Number(x) * keys) / 512)),
      );
      const tail =
        Number(type) & 128 && params ? Number(params.split(":")[0]) : time;
      return { id, column, time, end: Math.max(time, tail) };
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
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) =>
      paths.includes(normalize(name)) && originalSize <= MAX_ENTRY,
  });
  const resolved = new Map(
    Object.entries(files).map(([entry, data]) => [normalize(entry), data]),
  );
  const lookup = (names) =>
    names.map((name) => resolved.get(name)).find(Boolean);
  return {
    map,
    audio: lookup(audioPaths),
    background: lookup(backgroundPaths),
  };
}

export function makeScrollMap(map) {
  const bpmDurations = new Map();
  const red = map.timing.filter(
    (point) => point.uninherited && point.beatLength > 0,
  );
  red.forEach((point, index) => {
    const next = red[index + 1];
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
  let beat = red.length ? red[0].beatLength : baseBeat;
  let multiplier = 1;
  const segments = [];
  for (const point of map.timing) {
    const previous = segments[segments.length - 1];
    const position = previous
      ? previous.position + (point.time - previous.time) * previous.speed
      : point.time * (baseBeat / beat);
    if (point.uninherited && point.beatLength > 0) {
      beat = point.beatLength;
      multiplier = 1;
    } else if (point.beatLength < 0) {
      multiplier = Math.max(0.1, Math.min(10, -100 / point.beatLength));
    }
    segments.push({
      time: point.time,
      position,
      speed: (baseBeat / beat) * multiplier,
    });
  }
  const bars = [];
  red.forEach((point, index) => {
    const next = red[index + 1];
    const stop = next ? Math.min(next.time - 0.5, map.last) : map.last;
    const interval = point.beatLength * point.meter;
    if (interval < 5) return;
    for (
      let time = point.time + (point.effects & 8 ? interval : 0);
      time <= stop;
      time += interval
    ) {
      if (time >= map.first - 6000 && bars.length < 25000) bars.push(time);
    }
  });
  return {
    bars,
    position(time) {
      const index = upperBound(segments, time, (point) => point.time) - 1;
      const segment = segments[index];
      return segment
        ? segment.position + (time - segment.time) * segment.speed
        : time * (red.length ? baseBeat / red[0].beatLength : 1);
    },
  };
}
