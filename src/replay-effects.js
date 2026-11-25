import { upperBound } from "./format.js";

const frameTime = 1000 / 60;
const scoreRetention = 0.75;
const accuracyRetention = 0.5;
const holdTintDuration = 300;
export const BURST_LIFETIME = 1400;

export const clamp01 = (value) => Math.max(0, Math.min(1, value));
const easeOut = (value) => 1 - (1 - clamp01(value)) ** 2;

function glide(from, target, elapsed, retention) {
  return target + (from - target) * retention ** (elapsed / frameTime);
}

function tintAt(transition, time, rate) {
  if (!transition) return 0;
  const progress = clamp01(
    (time - transition.time) / (holdTintDuration * rate),
  );
  return transition.from + (transition.target - transition.from) * progress;
}

function judgementAlpha(age, initial) {
  return (
    (initial + (1 - initial) * easeOut(age / 20)) *
    (1 - clamp01((age - 180) / 40) ** 2)
  );
}

function randomSequence(seed) {
  let state = seed | 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) | 0;
    return (state >>> 0) / 0x100000000;
  };
}

function createBurst(time, sequence, random) {
  return {
    time,
    sequence,
    side: random() < 0.5 ? -1 : 1,
    variant: random(),
    particles: Array.from({ length: 16 }, (_, index) => ({
      side: index % 2 === 0 ? -1 : 1,
      delay: random() * 140,
      lifespan: 680 + random() * 580,
      horizontal: 110 + random() * 510,
      vertical: -650 + random() * 730,
      size: 0.64 + random() * 1.12,
      angle: random() * Math.PI,
      spin: (random() - 0.5) * 5,
      alpha: 0.3 + random() * 0.25,
    })),
  };
}

export function prepareReplayEffects(simulation, rate, seed) {
  const numbers = [];
  const combos = [];
  const bursts = [];
  const holdChanges = [];
  const holdTints = [];
  const random = randomSequence(seed || 0);
  let lastCombo = 0;
  let previous = {
    time: 0,
    score: 0,
    accuracy: 1,
    shownScore: 0,
    shownAccuracy: 1,
  };
  // Record the start of each transition so a seek produces the same frame as playback.
  for (const { time, combo, score, accuracy } of simulation.events) {
    if (score !== previous.score || accuracy !== previous.accuracy) {
      const elapsed = Math.max(0, (time - previous.time) / rate);
      previous = {
        time,
        score,
        accuracy,
        shownScore: glide(
          previous.shownScore,
          previous.score,
          elapsed,
          scoreRetention,
        ),
        shownAccuracy: glide(
          previous.shownAccuracy,
          previous.accuracy,
          elapsed,
          accuracyRetention,
        ),
      };
      numbers.push(previous);
    }
    if (combo !== lastCombo) {
      combos.push({ time, value: combo, previous: lastCombo });
      if (combo > 0 && combo % 100 === 0) {
        bursts.push(createBurst(time, bursts.length, random));
      }
      lastCombo = combo;
    }
  }

  for (const note of simulation.notes) {
    if (note.time === note.end) continue;
    for (const [start, stop] of note.spans) {
      if (stop <= start) continue;
      holdChanges.push({ time: start, delta: 1 }, { time: stop, delta: -1 });
    }
  }
  holdChanges.sort((a, b) => a.time - b.time);
  let heldCount = 0;
  for (let i = 0; i < holdChanges.length;) {
    const { time } = holdChanges[i];
    do {
      heldCount += holdChanges[i++].delta;
    } while (i < holdChanges.length && holdChanges[i].time === time);
    const previousTint = holdTints[holdTints.length - 1];
    const target = heldCount > 0 ? 1 : 0;
    if (target !== (previousTint ? previousTint.target : 0)) {
      holdTints.push({ time, target, from: tintAt(previousTint, time, rate) });
    }
  }

  // Stable reuses its judgement sprite, so a rapid hit inherits its current alpha.
  let previousHitTime = -Infinity;
  let previousAlpha = 0;
  const judgementAlphas = simulation.hits.map(({ time }) => {
    previousAlpha = judgementAlpha(
      (time - previousHitTime) / rate,
      previousAlpha,
    );
    previousHitTime = time;
    return previousAlpha;
  });
  return {
    rate,
    bursts,
    judgementAlphas,
    numbersAt(time) {
      const point =
        numbers[upperBound(numbers, time, (event) => event.time) - 1];
      if (!point) return { score: 0, accuracy: 1 };
      const age = (time - point.time) / rate;
      return {
        score: Math.round(
          glide(point.shownScore, point.score, age, scoreRetention),
        ),
        accuracy: glide(
          point.shownAccuracy,
          point.accuracy,
          age,
          accuracyRetention,
        ),
      };
    },
    comboAt(time) {
      const combo = combos[upperBound(combos, time, (event) => event.time) - 1];
      if (!combo) return null;
      const age = (time - combo.time) / rate;
      if (combo.value === 0) {
        if (age >= 200) return null;
        return {
          value: combo.previous,
          scaleX: 1 + (3 * age) / 200,
          scaleY: 1 + (3 * age) / 200,
          alpha: 0.8 * (1 - age / 200),
          color: "break",
        };
      }
      const hold =
        holdTints[upperBound(holdTints, time, (event) => event.time) - 1];
      return {
        value: combo.value,
        scaleX: 1,
        scaleY: 1 + 0.4 * (1 - clamp01(age / 300)),
        alpha: 1,
        color: hold && hold.target ? "hold" : "normal",
        holdMix: tintAt(hold, time, rate),
      };
    },
  };
}

export function judgementPose(result, age, noteId, initialAlpha) {
  const alpha = judgementAlpha(age, initialAlpha);
  // The legacy judgement has overlapping scale transforms at 40 ms.
  if (result === 0) {
    const motion = easeOut(age / 100);
    return {
      alpha,
      scale: 1.2 - 0.2 * motion,
      rotation: ((noteId % 17) / 16 - 0.5) * 0.2 * motion,
    };
  }
  let scale;
  if (age < 40) scale = 0.8 + 0.2 * clamp01(age / 40);
  else if (age < 80) scale = 0.85 - 0.15 * ((age - 40) / 40);
  else scale = 0.7 - 0.3 * clamp01((age - 180) / 40) ** 2;
  return { alpha, scale, rotation: 0 };
}
