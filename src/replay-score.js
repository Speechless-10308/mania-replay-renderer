import { accuracy, grade, SCORE_V2 } from "./format.js";
import { replayMods } from "./lazer-mods.js";
import { lazerRank, lazerRecordedScore } from "./lazer-score.js";

export function formatAccuracy(accuracy, mode) {
  // lazer's FormatUtils floors the ratio to four decimal places for display.
  const percent =
    mode === "lazer" ? Math.floor(accuracy * 10000) / 100 : accuracy * 100;
  return `${percent.toFixed(2)}%`;
}

export function replayScore(replay, mode, simulation = null) {
  if (mode === "lazer" && !simulation) return lazerRecordedScore(replay);
  const last = simulation?.at(Infinity);
  const counts = simulation?.counts || replay.counts;
  const ratio =
    mode === "lazer"
      ? last.accuracy
      : accuracy(counts, Boolean(replay.mods & SCORE_V2));
  const rank =
    mode === "lazer"
      ? simulation.failureTime === null
        ? lazerRank(counts, ratio, replayMods(replay, mode))
        : "F"
      : grade({ counts, mods: replay.mods });
  return {
    counts,
    accuracy: ratio,
    score: last?.score ?? replay.score,
    combo: simulation?.maxCombo ?? replay.combo,
    rank,
  };
}
