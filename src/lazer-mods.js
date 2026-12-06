import { MODS, NIGHTCORE, SCORE_V2, upperBound } from "./format.js";

const legacyMods = new Map(MODS.map(([bit, name]) => [name, bit]));
legacyMods.set("SV2", 29);
legacyMods.set("V2", 29);

export function replayMods(replay, mode) {
  if (replay.modList) return replay.modList;
  const mods = MODS.filter(([bit]) => replay.mods & (1 << bit))
    .filter(
      ([bit]) =>
        !(bit === 6 && replay.mods & NIGHTCORE) &&
        !(bit === 5 && replay.mods & (1 << 14)),
    )
    .map(([, acronym]) => ({
      acronym: mode === "lazer" && acronym === "Score V2" ? "SV2" : acronym,
    }));
  if (mode === "lazer" && replay.client !== "lazer")
    mods.push({ acronym: "CL" });
  return mods;
}

export function replayModBits(mods) {
  return mods.reduce(
    (bits, mod) =>
      bits |
      (legacyMods.has(mod.acronym) ? 1 << legacyMods.get(mod.acronym) : 0),
    0,
  );
}

export function rateMod(mods) {
  const mod = mods.find(({ acronym }) =>
    ["DT", "NC", "HT", "DC"].includes(acronym),
  );
  const configured = mod?.settings?.speed_change;
  return Number.isFinite(configured) && configured > 0
    ? configured
    : mod
      ? ["HT", "DC"].includes(mod.acronym)
        ? 0.75
        : 1.5
      : 1;
}

export function adjustPitch(mods) {
  const mod = mods.find(({ acronym }) =>
    ["DT", "NC", "HT", "DC"].includes(acronym),
  );
  return Boolean(
    mod &&
    (mod.acronym === "NC" ||
      mod.acronym === "DC" ||
      mod.settings?.adjust_pitch),
  );
}

// Seeded System.Random, as used by ManiaModRandom before sorting the columns.
function randomColumns(keys, seed) {
  const limit = 2147483647;
  const state = Array(56).fill(0);
  let last = 161803398 - Math.abs(Math.max(-limit, Math.trunc(seed)));
  state[55] = last;
  let next = 1;
  for (let i = 1; i < 55; i++) {
    const position = (21 * i) % 55;
    state[position] = next;
    next = last - next;
    if (next < 0) next += limit;
    last = state[position];
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < 56; i++) {
      state[i] -= state[1 + ((i + 30) % 55)];
      if (state[i] < 0) state[i] += limit;
    }
  }
  return Array.from({ length: keys }, (_, column) => {
    let order = state[column + 1] - state[column + 22];
    if (order === limit) order--;
    return { column, order: order < 0 ? order + limit : order };
  })
    .sort((a, b) => a.order - b.order)
    .map(({ column }) => column);
}

export function lazerBeatmap(map, mods) {
  let notes = map.notes;
  let breaks = map.breaks;
  for (const { acronym, settings } of mods) {
    if (acronym === "MR")
      notes = notes.map((note) => ({
        ...note,
        column: map.keys - 1 - note.column,
      }));
    if (acronym === "RD" && Number.isInteger(settings?.seed)) {
      const shuffled = randomColumns(map.keys, settings.seed);
      notes = notes.map((note) => ({ ...note, column: shuffled[note.column] }));
    }
    if (acronym === "HO")
      notes = notes.map((note) => ({ ...note, end: note.time }));
    if (acronym === "IN") {
      const timing = (map.timing || []).filter(
        (point) => point.uninherited && point.beatLength > 0,
      );
      const columns = Array.from({ length: map.keys }, () => []);
      for (const note of notes) columns[note.column].push(note);
      notes = columns
        .reduce(
          (all, column) =>
            all.concat(
              column.slice(0, -1).map((note, i) => {
                const next = column[i + 1].time;
                const duration = next - note.time;
                const beat =
                  timing[
                    Math.max(
                      0,
                      upperBound(timing, next, (point) => point.time) - 1,
                    )
                  ];
                return {
                  ...note,
                  end:
                    note.time +
                    Math.max(
                      duration / 2,
                      duration - (beat?.beatLength || 1000) / 4,
                    ),
                };
              }),
            ),
          [],
        )
        .sort((a, b) => a.time - b.time);
      breaks = [];
    }
  }
  if (notes === map.notes || !notes.length) return map;
  return {
    ...map,
    notes,
    breaks,
    first: notes[0].time,
    last: notes.reduce((end, note) => Math.max(end, note.end), notes[0].end),
  };
}

export function hasScoreV2(mods) {
  return Boolean(replayModBits(mods) & SCORE_V2);
}

const supported = new Set([
  "NF",
  "EZ",
  "HD",
  "HR",
  "SD",
  "DT",
  "HT",
  "NC",
  "DC",
  "FL",
  "PF",
  "FI",
  "RD",
  "MR",
  "CL",
  "SV2",
  "V2",
  "DA",
  "NR",
  "HO",
  "IN",
  "CS",
  "CO",
  "AT",
  "CN",
]);
export function unsupportedLazerMods(mods) {
  return mods.filter(
    ({ acronym, settings }) =>
      !supported.has(acronym) ||
      (acronym === "RD" && !Number.isInteger(settings?.seed)) ||
      (["NC", "DC"].includes(acronym) &&
        rateMod([{ acronym, settings }]) !== rateMod([{ acronym }])),
  );
}
