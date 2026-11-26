// Schedule in beatmap time so a seek, rate change and video export share the
// same percussion, including the phase after a red line.
export function* nightcoreBeats(map, start, end) {
  const tempo = map.timing.filter(
    ({ uninherited, beatLength }) =>
      uninherited && beatLength > 0 && Number.isFinite(beatLength),
  );
  const hats = map.sliderTickRate > 0 && map.sliderTickRate % 2 === 0;
  for (const [index, point] of tempo.entries()) {
    const step = point.beatLength / 2;
    const stop = Math.min(tempo[index + 1]?.time ?? end, end);
    // Ignore malformed timing sections that would emit hundreds of beats per second.
    if (step < 5) continue;
    const measureGroup = point.meter * 2 * 4;
    const first = Math.max(0, Math.ceil((start - point.time) / step));
    const last = Math.ceil((stop - point.time) / step);
    if (!Number.isSafeInteger(last)) continue;
    for (let beat = first; beat < last; beat++) {
      const time = point.time + beat * step;
      if (beat % measureGroup === 0 && (beat > 0 || !(point.effects & 8)))
        yield { time, name: "nightcore-finish" };
      // The stable client wraps the quaver index by the timing point's meter
      // before advancing the kick/clap pattern, including odd meters.
      const phase = (beat % point.meter) % 4;
      if (phase === 0) yield { time, name: "nightcore-kick" };
      else if (phase === 2) yield { time, name: "nightcore-clap" };
      else if (hats) yield { time, name: "nightcore-hat" };
    }
  }
}
