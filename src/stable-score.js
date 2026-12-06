// ScoreV1 rules adapted from Mania Replay Analyzer (MIT).
// ScoreV2 weights and accumulation checked against the installed stable client.
import { accuracy, JUDGEMENTS } from "./format.js";

const V1_BONUS_RESET_COMBO = 384;
const V1_BONUS_CHANGES = { 320: 2, 300: 1, 200: -8, 100: -24, 50: -44 };
const V1_BONUS_WEIGHTS = { 320: 32, 300: 32, 200: 16, 100: 8, 50: 4, 0: 0 };
const LOG_BASE = Math.log(4);
const MAX_LOG_WEIGHT = Math.log(400) / LOG_BASE;

export function comboWeight(combo) {
  return Math.min(MAX_LOG_WEIGHT, Math.max(0.5, Math.log(combo) / LOG_BASE));
}

export function roundToEven(score) {
  const lower = Math.floor(score);
  return score - lower === 0.5 ? lower + (lower % 2) : Math.round(score);
}

function modMultiplier(mods, keyCoop) {
  return (
    (mods & 1 ? 0.5 : 1) *
    (mods & 2 ? 0.5 : 1) *
    (mods & 256 ? 0.5 : 1) *
    (mods & (128 | 4096 | 8192) ? 0 : 1) *
    (keyCoop ? 0.9 : 1)
  );
}

export function scoreStableJudgements(events, notes, mods, v2) {
  const counts = {};
  let combo = 0;
  let maxCombo = 0;
  let currentAccuracy = 1;
  let bonus = 100;
  let v1Score = 0;
  let v2Pool = 0;
  let fullComboPool = 0;
  const scoringMods = 0x100458;
  const keyCoop = Boolean(mods & (1 << 25));
  const base =
    (500000 / notes.length) * modMultiplier(mods & ~scoringMods, keyCoop);
  const localMultiplier = modMultiplier(mods & scoringMods, keyCoop);
  const v2Multiplier = modMultiplier(mods & ~1, keyCoop);
  const total = v2
    ? notes.length + notes.filter((note) => note.hold).length
    : notes.length;
  if (v2) {
    for (let i = 1; i <= total; i++) fullComboPool += 300 * comboWeight(i);
  }

  for (const event of events) {
    const { type, result } = event;
    if (type === "hit") {
      counts[result] = ((counts[result] || 0) + 1) & 0xffff;
      currentAccuracy = Math.fround(accuracy(counts, v2));
    }
    const previousCombo = combo;
    combo = type === "break" || result === 0 ? 0 : combo + 1;
    maxCombo = Math.max(combo, maxCombo);
    let score;
    if (v2) {
      if (combo > 0 && type === "hit") {
        v2Pool += Math.min(result, 300) * comboWeight(combo);
      }
      const judged = JUDGEMENTS.reduce(
        (sum, value) => sum + (counts[value] || 0),
        0,
      );
      const exponent = Math.fround(2 + Math.fround(2 * currentAccuracy));
      const accuracyPart =
        800000 * currentAccuracy ** exponent * (judged / total);
      score = roundToEven(
        ((200000 * v2Pool) / fullComboPool + accuracyPart) * v2Multiplier,
      );
    } else {
      if (result === 0) bonus = 0;
      else if (type === "hit") {
        const change = V1_BONUS_CHANGES[result];
        bonus += change < 0 ? change / localMultiplier : change;
      }
      // The refill observes the previous combo, including on hold ticks and breaks.
      if (previousCombo && previousCombo % V1_BONUS_RESET_COMBO === 0)
        bonus = 100;
      bonus = Math.max(0, Math.min(100, bonus));
      const increment =
        type === "hit"
          ? (Math.sqrt(bonus) * V1_BONUS_WEIGHTS[result] * base) / 320 +
            (result * base) / 320
          : 0;
      score = Math.trunc(v1Score) + Math.trunc(increment);
      v1Score += increment;
    }
    Object.assign(event, { combo, score, accuracy: currentAccuracy });
  }
  if (!v2 && events.length) {
    const score = roundToEven(v1Score);
    events[events.length - 1].score = score === 999999 ? 1000000 : score;
  }
  return { counts, maxCombo };
}
