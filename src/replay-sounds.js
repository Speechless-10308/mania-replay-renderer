import { t } from "./i18n.js";
import { NIGHTCORE, upperBound } from "./format.js";
import { findSound, soundFile } from "./sound-assets.js";
import { nightcoreBeats } from "./nightcore.js";

const banks = ["", "normal", "soft", "drum"];
const formats = [
  [1, "hitnormal"],
  [2, "hitwhistle"],
  [4, "hitfinish"],
  [8, "hitclap"],
];
const decoded = new WeakMap();
const volume = (percent) => Math.max(0, Math.min(100, percent)) / 100;

function skinSample(skin, names) {
  if (!skin) return [];
  const own = names.map((name) => findSound(skin.sounds, name)).filter(Boolean);
  return own.concat(skinSample(skin.fallback, names));
}

export function noteSamples(note, map, files, skin) {
  const { sample } = note;
  const index = upperBound(map.timing, note.end + 5, (point) => point.time) - 1;
  const point = map.timing[Math.max(0, index)];
  const defaultBank = banks.includes(map.sampleBank) && map.sampleBank;
  const normal =
    banks[sample.normal] || banks[point?.bank] || defaultBank || "normal";
  const addition = banks[sample.addition] || normal;
  const number = sample.index || point?.sampleIndex || 0;
  const gain = volume(
    sample.volume || (point?.volume ?? map.sampleVolume ?? 100),
  );
  if (!(gain > 0)) return [];
  if (sample.filename) {
    const file = findSound(files, sample.filename);
    return file ? [{ sources: [file], gain }] : [];
  }
  const flags = sample.flags & 15 || 1;
  return formats
    .filter(([flag]) => flags & flag)
    .map(([flag, name]) => {
      const stem = `${flag === 1 ? normal : addition}-${name}`;
      const mapSample =
        number > 0 && findSound(files, stem + (number > 1 ? number : ""));
      const sources = [mapSample, ...skinSample(skin, [stem, name])].filter(
        Boolean,
      );
      return { sources, gain };
    });
}

function* notePresses(simulation, holdWindow) {
  const judgedStarts = new Map();
  for (const hit of simulation.hits) {
    if (hit.phase === "tap" || hit.phase === "head")
      judgedStarts.set(hit.noteId, hit);
  }
  const lanes = simulation.inputs.map(() => []);
  for (const note of simulation.notes) {
    const hit = judgedStarts.get(note.id);
    let hitTime;
    if (hit?.result > 0) hitTime = hit.time;
    else if (!hit && note.end > note.time) {
      // ScoreV1 records the hold head in its pressed spans.
      const start = note.spans[0]?.[0];
      if (Math.abs(start - note.time) <= holdWindow) hitTime = start;
    }
    lanes[note.column].push({ note, hitTime });
  }

  for (const [column, inputs] of simulation.inputs.entries()) {
    const notes = lanes[column];
    const matched = new Map();
    for (const { note, hitTime } of notes) {
      if (hitTime === undefined) continue;
      if (!matched.has(hitTime)) matched.set(hitTime, []);
      matched.get(hitTime).push(note);
    }
    let next = 0;
    for (const { time, down } of inputs) {
      if (!down) continue;
      const hit = matched.get(time)?.shift();
      if (hit) {
        yield { time, note: hit };
        continue;
      }
      while (next < notes.length) {
        const { note, hitTime } = notes[next];
        if (note.time >= time && (hitTime === undefined || hitTime > time))
          break;
        next++;
      }
      if (next < notes.length) yield { time, note: notes[next].note };
    }
  }
}

export function replaySampleEvents(
  { map, replay, simulation, hitWindows, soundFiles, effects },
  skin,
) {
  const files = soundFiles || new Map();
  const events = [];
  const add = (time, sources, gain = 1) => {
    if (gain > 0 && sources.length) events.push({ time, sources, gain });
  };
  for (const { note, time } of notePresses(simulation, hitWindows[4])) {
    if (!note.sample) continue;
    for (const { sources, gain } of noteSamples(note, map, files, skin))
      add(time, sources, gain);
  }
  let previousCombo = 0;
  for (const event of simulation.events) {
    if (event.combo === 0 && previousCombo >= 20)
      add(
        event.time,
        [
          findSound(files, "combobreak"),
          ...skinSample(skin, ["combobreak"]),
        ].filter(Boolean),
      );
    previousCombo = event.combo;
  }
  const comboNames = new Set();
  for (const layer of [files, skin?.sounds, skin?.fallback?.sounds])
    if (layer)
      for (const name of layer.keys()) {
        const stem = name.replace(soundFile, "");
        if (/^comboburst-\d+$/.test(stem)) comboNames.add(stem);
      }
  const variants = [...comboNames].sort(
    (a, b) => Number(a.slice(11)) - Number(b.slice(11)),
  );
  for (const burst of effects.bursts) {
    const numbered =
      variants.length &&
      variants[
        skin?.config.general.get("comboburstrandom") === "1"
          ? Math.floor(burst.variant * variants.length)
          : burst.sequence % variants.length
      ];
    const names =
      !numbered || skin?.config.general.get("customcomboburstsounds") !== "1"
        ? ["comboburst", numbered].filter(Boolean)
        : [numbered];
    add(
      burst.time,
      [
        ...names.map((name) => findSound(files, name)),
        ...skinSample(skin, names),
      ].filter(Boolean),
    );
  }
  for (const { time, layer, filename, volume: level } of map.storyboardSounds ||
    []) {
    const file = findSound(files, filename);
    if (!file) continue;
    const passing = simulation.at(time).health > 0;
    if ((layer === 1 && passing) || (layer === 2 && !passing)) continue;
    add(time, [file], volume(level));
  }
  if (replay?.mods & NIGHTCORE) {
    const sources = new Map();
    const start = Math.max(0, map.first - 2200);
    const end =
      simulation.failureTime ?? Math.max(map.last + 1250, replay.endTime);
    for (const { time, name } of nightcoreBeats(map, start, end)) {
      if (!sources.has(name)) sources.set(name, skinSample(skin, [name]));
      add(time, sources.get(name));
    }
  }
  return {
    events: events.sort((a, b) => a.time - b.time),
    applause: [
      findSound(files, "applause"),
      ...skinSample(skin, ["applause"]),
    ].filter(Boolean),
  };
}

export async function prepareReplaySounds(model, skin, log) {
  if (typeof OfflineAudioContext !== "function") return { events: [] };
  const context = new OfflineAudioContext(2, 1, 48000);
  async function read(sources) {
    for (const source of sources) {
      if (!decoded.has(source)) {
        decoded.set(
          source,
          Promise.resolve()
            .then(source)
            .then((blob) => blob.arrayBuffer())
            .then((buffer) => context.decodeAudioData(buffer))
            .catch((error) => {
              log("warn", t("音效解码失败"), error.message);
              return null;
            }),
        );
      }
      const buffer = await decoded.get(source);
      if (buffer) return buffer;
    }
    return null;
  }
  const { events, applause } = replaySampleEvents(model, skin);
  const resolved = await Promise.all(
    events.map(async ({ time, sources, gain }) => ({
      time,
      gain,
      buffer: await read(sources),
    })),
  );
  return {
    events: resolved.filter(({ buffer }) => buffer),
    applause: await read(applause),
  };
}
