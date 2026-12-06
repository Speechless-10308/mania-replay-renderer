import { JUDGEMENTS, SCORE_V2 } from "./format.js";
import { LocalizedError } from "./i18n.js";
import { rateMod, replayModBits, replayMods } from "./lazer-mods.js";
import { comboWeight, roundToEven } from "./stable-score.js";

const names = ["perfect", "great", "good", "ok", "meh", "miss"];

export function readLazerScoreInfo(source, headerCounts) {
  let lazer;
  try {
    lazer = JSON.parse(source);
  } catch {
    throw new LocalizedError("lazer 回放成绩数据无效。");
  }
  if (!Array.isArray(lazer?.mods))
    throw new LocalizedError("lazer 回放成绩数据无效。");
  const modList = lazer.mods.filter((mod) => typeof mod?.acronym === "string");
  return {
    lazer,
    modList,
    mods: replayModBits(modList),
    counts: lazerCounts(lazer.statistics) || headerCounts,
  };
}

export function lazerCounts(statistics) {
  if (!statistics || typeof statistics !== "object") return null;
  const counts = {};
  for (const [index, result] of JUDGEMENTS.entries()) {
    const name = names[index];
    // API JSON uses snake case. Some client exports use the C# enum name.
    const count =
      statistics[name] ?? statistics[name[0].toUpperCase() + name.slice(1)];
    if (Number.isSafeInteger(count) && count >= 0) counts[result] = count;
  }
  return counts;
}

export function lazerAccuracy(counts, maximum) {
  const total =
    maximum ??
    JUDGEMENTS.reduce((sum, result) => sum + (counts[result] || 0), 0);
  return total > 0
    ? JUDGEMENTS.reduce(
        (sum, result) => sum + (counts[result] || 0) * Math.min(result, 305),
        0,
      ) /
        (total * 305)
    : 1;
}

export function lazerRank(counts, accuracy, mods) {
  const silver = mods.some(({ acronym }) =>
    ["HD", "FI", "FL", "CO"].includes(acronym),
  );
  if (
    accuracy === 1 ||
    (accuracy >= 0.95 && ![200, 100, 50, 0].some((result) => counts[result]))
  )
    return silver ? "SSH" : "SS";
  if (accuracy >= 0.95) return silver ? "SH" : "S";
  return accuracy >= 0.9
    ? "A"
    : accuracy >= 0.8
      ? "B"
      : accuracy >= 0.7
        ? "C"
        : "D";
}

export function lazerMultiplier(mods) {
  let multiplier = 1;
  for (const mod of mods) {
    const { acronym } = mod;
    if (["NF", "EZ", "DA", "WU", "WD", "AS"].includes(acronym))
      multiplier *= 0.5;
    if (["NR", "HO", "CS"].includes(acronym) || /^(?:[1-9]|10)K$/.test(acronym))
      multiplier *= 0.9;
    if (["HT", "DC"].includes(acronym)) {
      const rate = rateMod([mod]);
      const value = Math.trunc(rate * 10) / 10 - 1;
      multiplier *= rate >= 1 ? 1 + value / 5 : 0.6 + value;
    }
  }
  return multiplier;
}

function totalScore(combo, accuracy, progress = 1) {
  return roundToEven(
    150000 * combo + 850000 * accuracy ** (2 + 2 * accuracy) * progress,
  );
}

export function scoreLazerJudgements(events, notes, mods) {
  const total = notes.reduce((sum, note) => sum + (note.hold ? 2 : 1), 0);
  let maximumComboPortion = 0;
  for (let i = 1; i <= total; i++) maximumComboPortion += 300 * comboWeight(i);
  const multiplier = lazerMultiplier(mods);
  const counts = {};
  let combo = 0;
  let maxCombo = 0;
  let comboPortion = 0;
  let judged = 0;
  let earned = 0;
  for (const event of events) {
    if (event.type === "hit") {
      counts[event.result] = (counts[event.result] || 0) + 1;
      earned += Math.min(event.result, 305);
      judged++;
    }
    combo = event.result ? combo + 1 : 0;
    maxCombo = Math.max(maxCombo, combo);
    if (combo) comboPortion += Math.min(event.result, 300) * comboWeight(combo);
    const accuracy = judged ? earned / (305 * judged) : 1;
    const score = roundToEven(
      totalScore(comboPortion / maximumComboPortion, accuracy, judged / total) *
        multiplier,
    );
    Object.assign(event, { combo, score, accuracy });
  }
  return { counts, maxCombo };
}

export function lazerRecordedScore(replay) {
  const native = replay.client === "lazer";
  const counts = replay.counts;
  const mods = replayMods(replay, "lazer");
  const maximum = lazerCounts(replay.lazer?.maximum_statistics);
  const accuracy = lazerAccuracy(counts, maximum?.[320]);
  const savedRank =
    { X: "SS", XH: "SSH" }[replay.lazer?.rank] || replay.lazer?.rank;
  const rank = savedRank || lazerRank(counts, accuracy, mods);
  let score = replay.score;
  const multiplier = lazerMultiplier(mods);
  if (native && replay.version < 30000017 && multiplier > 0) {
    const previousMultiplier =
      multiplier * (mods.some(({ acronym }) => acronym === "CL") ? 0.96 : 1);
    score = roundToEven(
      (replay.lazer?.total_score_without_mods ??
        roundToEven(score / previousMultiplier)) * multiplier,
    );
  } else if (!native && !(replay.mods & SCORE_V2)) {
    const legacyMultiplier =
      (replay.mods & 1 ? 0.5 : 1) *
      (replay.mods & 2 ? 0.5 : 1) *
      (replay.mods & 256 ? 0.5 : 1);
    score = roundToEven(
      totalScore(score / roundToEven(1000000 * legacyMultiplier), accuracy) *
        multiplier,
    );
  }
  return { counts, accuracy, score, combo: replay.combo, rank };
}
