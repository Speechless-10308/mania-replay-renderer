export function clampScrollSpeed(speed) {
  return Math.max(1, Math.min(40, Math.round(speed)));
}

export function stableScrollSpeed(replay, baseBeat, rate) {
  // Stable uses the rounded reference BPM for the Universal speed setting.
  const bpm = Math.round(60000 / baseBeat);
  const effectivePerStep = 100 / Math.max(1, bpm * rate);
  const recorded = replay.effectiveScrollSpeed;
  const isLegacySetting =
    replay.version >= 20141029 && replay.version < 20151010;
  const effective = !recorded
    ? 28 * effectivePerStep
    : isLegacySetting
      ? clampScrollSpeed(recorded) * effectivePerStep
      : recorded;
  // Native note positions are already in 480-height units. The skin texture
  // scale of 1.6 applies to image sizes only.
  const unitsPerEffectiveSpeed = 21 / baseBeat;
  return {
    value: clampScrollSpeed(effective / effectivePerStep),
    recordedScale: effective * unitsPerEffectiveSpeed,
    scalePerStep: effectivePerStep * unitsPerEffectiveSpeed,
  };
}

export function lazerScrollSpeed(rate) {
  const value = 8;
  // DrawableManiaRuleset: 11485 ms at scroll speed 1, normalized for
  // a 402-unit judgement line and the replay's original track rate.
  const scalePerStep = 402 / (11485 * rate);
  return { value, recordedScale: value * scalePerStep, scalePerStep };
}
