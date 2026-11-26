const fade = 250;
export const resultsRevealTime = fade + 120;
export const resultsTransitionTime = resultsRevealTime + fade;
export const failureFallTime = 900;

export function failureAudio(elapsed, rate) {
  const time = Math.max(0, Math.min(failureFallTime, elapsed));
  const progress = time / failureFallTime;
  const slowdown = rate - Math.min(rate, 0.25);
  return {
    rate: rate - slowdown * progress,
    offset: time * (rate - (slowdown * progress) / 2),
    gain: 1 - progress,
  };
}

export function resultsTransitionOpacity(elapsed) {
  return Math.max(
    0,
    Math.min(1, elapsed / fade, (resultsTransitionTime - elapsed) / fade),
  );
}
