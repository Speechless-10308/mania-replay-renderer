import { upperBound } from "./format.js";
import { clamp01 } from "./replay-effects.js";

const ease = (time) => 1 - (1 - clamp01(time)) ** 5;

export function prepareLazerHealth(hits, rate) {
  const successes = [];
  const misses = [];
  function defaultGlow(point, time) {
    const age = (time - point.time) / rate;
    if (age < 50)
      return point.from + (point.peak - point.from) * ease(age / 50);
    return 0.6 + (point.peak - 0.6) * (1 - ease((age - 150) / 500));
  }
  for (const hit of hits) {
    if (!hit.result) {
      misses.push(hit.time);
      continue;
    }
    const previous = successes[successes.length - 1];
    if (previous?.time === hit.time) continue;
    const from = previous ? defaultGlow(previous, hit.time) : 0.6;
    successes.push({ time: hit.time, from, peak: Math.min(1, from + 0.05) });
  }
  return (time) => {
    const point =
      successes[upperBound(successes, time, ({ time }) => time) - 1];
    const miss = misses[upperBound(misses, time) - 1];
    const age = point ? (time - point.time) / rate : Infinity;
    return {
      glow: point ? defaultGlow(point, time) : 0.6,
      flash: age < 30 ? ease(age / 30) : 1 - ease((age - 30) / 300),
      hitAge: age,
      miss,
    };
  };
}
