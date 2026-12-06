import { NIGHTCORE, upperBound } from "./format.js";
import { judgeStable } from "./stable-judgement.js";
import { judgeLazer } from "./lazer-judgement.js";
import { replayMods } from "./lazer-mods.js";

export function trackRate(mods) {
  if (mods & ((1 << 6) | NIGHTCORE)) return 1.5;
  return mods & (1 << 8) ? 0.75 : 1;
}

function laneInputs(frames, keys, indexed = false) {
  const inputs = Array.from({ length: keys }, () => []);
  let held = 0;
  for (const [index, frame] of frames.entries()) {
    const changed = held ^ frame.keys;
    for (let column = 0; column < keys; column++) {
      const bit = 1 << column;
      if (changed & bit)
        inputs[column].push({
          time: frame.time,
          down: Boolean(frame.keys & bit),
          ...(indexed ? { index } : {}),
        });
    }
    held = frame.keys;
  }
  return inputs;
}

export function simulate(map, replay, scoringMode = "stable") {
  const { frames, judgementFrames = frames, mods, life = [] } = replay;
  // A zero followed by another life sample is not a recorded stop.
  const lastLife = life[life.length - 1];
  const failureTime =
    !(mods & 1) && lastLife?.[1] <= 0
      ? lastLife[0]
      : replay.lazer?.rank === "F"
        ? replay.endTime
        : null;
  const mirror = scoringMode === "stable" && Boolean(mods & (1 << 30));
  const chartNotes = map.notes.map((note) => ({
    ...note,
    column: mirror ? map.keys - 1 - note.column : note.column,
  }));
  const lazer = scoringMode === "lazer";
  let lastFrameTime = -Infinity;
  const orderedFrames = lazer
    ? judgementFrames.filter((frame) => {
        if (frame.time < lastFrameTime) return false;
        lastFrameTime = frame.time;
        return true;
      })
    : frames;
  const playbackFrames =
    failureTime === null
      ? orderedFrames
      : orderedFrames.slice(
          0,
          upperBound(orderedFrames, failureTime, (frame) => frame.time),
        );
  const inputs = laneInputs(playbackFrames, map.keys, lazer);
  const {
    notes = chartNotes,
    events,
    counts,
    maxCombo,
  } = lazer
    ? judgeLazer(
        chartNotes,
        inputs,
        playbackFrames,
        map.od,
        replayMods(replay, scoringMode),
        failureTime ?? Infinity,
      )
    : judgeStable(
        chartNotes,
        judgementFrames,
        map.keys,
        map.od,
        mods,
        failureTime ?? Infinity,
      );
  const hits = events.filter((event) => event.type === "hit");
  let runningCounts = {};
  let highestCombo = 0;
  const stats = events.map((event) => {
    if (event.type === "hit")
      runningCounts = {
        ...runningCounts,
        [event.result]: (runningCounts[event.result] || 0) + 1,
      };
    highestCombo = Math.max(highestCombo, event.combo);
    return { counts: runningCounts, maxCombo: highestCombo };
  });
  return {
    notes,
    inputs,
    events,
    hits,
    counts,
    maxCombo,
    failureTime,
    statsAt(time) {
      const index = upperBound(events, time, (event) => event.time) - 1;
      return stats[index] || { counts: {}, maxCombo: 0 };
    },
    at(time) {
      if (failureTime !== null) time = Math.min(time, failureTime);
      const state = events[upperBound(events, time, (event) => event.time) - 1];
      const hitIndex = upperBound(hits, time, (event) => event.time);
      const keys =
        playbackFrames[
          upperBound(playbackFrames, time, (frame) => frame.time) - 1
        ];
      const lifeIndex = upperBound(life, time, (pair) => pair[0]);
      const left = life[lifeIndex - 1];
      const right = life[lifeIndex];
      const health =
        left && right
          ? left[1] +
            ((right[1] - left[1]) * (time - left[0])) / (right[0] - left[0])
          : left
            ? left[1]
            : 1;
      return {
        combo: 0,
        accuracy: 1,
        ...state,
        score: state ? state.score : 0,
        keys: keys ? keys.keys : 0,
        health,
        hitIndex,
      };
    },
  };
}
