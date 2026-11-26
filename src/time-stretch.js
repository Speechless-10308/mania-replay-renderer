// Waveform-similarity overlap-add. Align both channels with the same offset
// and use the nominal target for every window so timing errors cannot accumulate.
const hop = 960; // 20 ms at the export mixer's 48 kHz.
const search = 480;
const stride = 8;
const fade = Float32Array.from(
  { length: hop },
  (_, i) => (1 - Math.cos((Math.PI * i) / hop)) / 2,
);

function align([left, right], reference, expected) {
  if (expected + hop <= 0 || expected >= left.length) return expected;
  let energy = 0;
  for (let i = 0; i < hop; i += stride) {
    const l = left[reference + i] || 0;
    const r = right[reference + i] || 0;
    energy += l * l + r * r;
  }
  if (energy < 1e-6) return expected;
  let best = expected;
  let bestMatch = 0;
  for (let shift = -search; shift <= search; shift += stride) {
    const candidate = expected + shift;
    let dot = 0;
    let power = 0;
    for (let i = 0; i < hop; i += stride) {
      const l = left[candidate + i] || 0;
      const r = right[candidate + i] || 0;
      dot += l * (left[reference + i] || 0) + r * (right[reference + i] || 0);
      power += l * l + r * r;
    }
    const match = dot > 0 ? dot / Math.sqrt(energy * power) : 0;
    const score = match - 0.015 * (Math.abs(shift) / search);
    if (score > bestMatch) {
      bestMatch = score;
      best = candidate;
    }
  }
  return best;
}

export function stretchMusic(channels, origin, rate) {
  let current = Math.round(origin);
  let previous = current - hop;
  let position = 0;
  return (targets, length) => {
    for (let written = 0; written < length;) {
      const offset = position % hop;
      if (offset === 0 && position > 0) {
        previous = current;
        current = align(
          channels,
          previous + hop,
          Math.round(origin + position * rate),
        );
      }
      const count = Math.min(hop - offset, length - written);
      for (const [channel, input] of channels.entries()) {
        const target = targets[channel];
        for (let i = 0; i < count; i++) {
          const index = offset + i;
          const a = input[previous + hop + index] || 0;
          const b = input[current + index] || 0;
          target[written + i] = a + (b - a) * fade[index];
        }
      }
      position += count;
      written += count;
    }
  };
}
