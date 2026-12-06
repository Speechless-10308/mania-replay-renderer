import { LocalizedError } from "./i18n.js";
export const SCORE_V2 = 1 << 29;
export const HIDDEN = 1 << 3;
export const NIGHTCORE = 1 << 9;
export const FLASHLIGHT = 1 << 10;
export const FADE_IN = 1 << 20;
export const MODS = [
  [0, "NF"],
  [1, "EZ"],
  [3, "HD"],
  [4, "HR"],
  [5, "SD"],
  [6, "DT"],
  [8, "HT"],
  [9, "NC"],
  [10, "FL"],
  [14, "PF"],
  [20, "FI"],
  [21, "RD"],
  [29, "Score V2"],
  [30, "MR"],
];

export const JUDGEMENTS = [320, 300, 200, 100, 50, 0];
export const FIRST_LAZER_VERSION = 30000000;
const decoder = new TextDecoder();

class ReplayReader {
  constructor(input) {
    this.view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    this.input = input;
    this.offset = 0;
  }

  read(type, size) {
    const value = this.view[type](this.offset, true);
    this.offset += size;
    return value;
  }

  bytes(size) {
    if (size < 0 || size > this.input.length - this.offset) {
      throw new LocalizedError("回放文件在字段结束前截断了。");
    }
    const value = this.input.subarray(this.offset, this.offset + size);
    this.offset += size;
    return value;
  }

  string() {
    const marker = this.read("getUint8", 1);
    if (marker === 0) return "";
    if (marker !== 11) throw new LocalizedError("回放字符串格式无效。");
    let length = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const digit = this.read("getUint8", 1);
      length += (digit & 127) * 2 ** shift;
      if (digit < 128) return decoder.decode(this.bytes(length));
    }
    throw new LocalizedError("回放字符串长度无效。");
  }
}

export function readReplay(input) {
  const reader = new ReplayReader(input);
  const mode = reader.read("getUint8", 1);
  if (mode !== 3) throw new LocalizedError("请选择 osu!mania 的 .osr 回放。");
  const version = reader.read("getInt32", 4);
  const hash = reader.string().toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(hash))
    throw new LocalizedError("回放缺少有效的谱面 MD5。");
  const player = reader.string();
  const replayHash = reader.string();
  const counts = {};
  for (const result of [300, 100, 50, 320, 200, 0]) {
    counts[result] = reader.read("getUint16", 2);
  }
  const score = reader.read("getUint32", 4);
  const combo = reader.read("getUint16", 2);
  const fullCombo = Boolean(reader.read("getUint8", 1));
  const mods = reader.read("getUint32", 4);
  const life = reader
    .string()
    .split(",")
    .filter(Boolean)
    .map((pair) => pair.split("|").map(Number))
    .filter(([time, value]) => Number.isFinite(time) && Number.isFinite(value))
    .sort((a, b) => a[0] - b[0]);
  // .NET ticks are 100 ns since 0001-01-01. Read as halves for ES2015 output.
  const low = reader.read("getUint32", 4);
  const high = reader.read("getUint32", 4);
  const date = new Date((high * 2 ** 32 + low) / 10000 - 62135596800000);
  const compressed = readCompressed(reader, 64 * 1024 * 1024);
  if (!compressed) throw new LocalizedError("回放缺少 LZMA 输入数据。");
  const client = version >= FIRST_LAZER_VERSION ? "lazer" : "stable";
  let compressedScoreInfo = null;
  if (version >= FIRST_LAZER_VERSION + 1) {
    reader.bytes(8); // Legacy online score ID, before the lazer score payload.
    compressedScoreInfo = readCompressed(reader, 1024 * 1024);
  }
  return {
    version,
    client,
    hash,
    player,
    replayHash,
    counts,
    score,
    combo,
    fullCombo,
    mods,
    life,
    date,
    compressed,
    compressedScoreInfo,
  };
}

function readCompressed(reader, maxLength) {
  const length = reader.read("getInt32", 4);
  if (length <= 0) return null;
  const compressed = reader.bytes(length);
  if (compressed.length < 13)
    throw new LocalizedError("回放缺少 LZMA 输入数据。");
  const outputLength = new DataView(
    compressed.buffer,
    compressed.byteOffset,
    13,
  );
  const sizeLow = outputLength.getUint32(5, true);
  const sizeHigh = outputLength.getUint32(9, true);
  const unknownSize = sizeLow === 0xffffffff && sizeHigh === 0xffffffff;
  if (!unknownSize && (sizeHigh || sizeLow > maxLength)) {
    throw new LocalizedError("解压后的回放数据超过 {limit} MiB。", {
      limit: maxLength / (1024 * 1024),
    });
  }
  return compressed;
}

export function parseFrames(source, client = "stable") {
  const frames = [];
  const judgementFrames = [];
  let time = 0;
  let seed = null;
  let previousKeys = 0;
  let effectiveScrollSpeed;
  for (const line of source.split(",")) {
    if (!line) continue;
    const fields = line.split("|");
    const elapsed = Number(fields[0]);
    if (elapsed === -12345) {
      seed = Number(fields[3]);
      continue;
    }
    if (!Number.isFinite(elapsed)) continue;
    const whole = Math.floor(elapsed);
    time +=
      client === "lazer" && elapsed - whole === 0.5
        ? whole + (Math.abs(whole) % 2)
        : client === "lazer"
          ? Math.round(Math.fround(elapsed))
          : elapsed;
    const keys =
      client === "lazer" ? Math.trunc(Number(fields[1])) : Number(fields[1]);
    if (client === "stable" && keys === 256 && Number(fields[2]) === -500)
      continue;
    if (Number.isInteger(keys) && keys >= 0)
      judgementFrames.push({ time, keys });
    if (
      !Number.isInteger(keys) ||
      keys < 0 ||
      (frames.length && time < frames[frames.length - 1].time)
    )
      continue;
    if (client === "stable" && effectiveScrollSpeed === undefined) {
      const speed = Number(fields[2]);
      if (Number.isFinite(speed) && speed > 0) effectiveScrollSpeed = speed;
    }
    if (frames.length === 0 || keys !== previousKeys) {
      frames.push({ time, keys });
      previousKeys = keys;
    }
  }
  if (!frames.length) throw new LocalizedError("回放没有可以播放的输入帧。");
  return {
    frames,
    judgementFrames,
    seed,
    effectiveScrollSpeed,
    endTime: Math.max(time, frames[frames.length - 1].time),
  };
}

export function accuracy(counts, scoreV2) {
  let value = 0;
  let total = 0;
  for (const judgement of JUDGEMENTS) {
    const count = counts[judgement] || 0;
    value += count * Math.min(judgement, scoreV2 ? 305 : 300);
    total += count;
  }
  return total === 0 ? 1 : value / (total * (scoreV2 ? 305 : 300));
}

export function grade(replay) {
  const ratio = accuracy(replay.counts, Boolean(replay.mods & SCORE_V2));
  if (ratio === 1) return "SS";
  if (ratio > 0.95) return "S";
  if (ratio > 0.9) return "A";
  if (ratio > 0.8) return "B";
  if (ratio > 0.7) return "C";
  return "D";
}

export function displayMods(bits) {
  return (
    MODS.filter(([bit]) => bits & (1 << bit))
      .filter(
        ([bit]) =>
          !(bit === 6 && bits & (1 << 9)) && !(bit === 5 && bits & (1 << 14)),
      )
      .map(([, label]) => label)
      .join(" · ") || "No Mod"
  );
}

export function upperBound(values, target, getValue = (value) => value) {
  let start = 0;
  let end = values.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (getValue(values[middle]) <= target) start = middle + 1;
    else end = middle;
  }
  return start;
}
