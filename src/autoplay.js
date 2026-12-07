// Release timings follow osu!lazer's ManiaAutoGenerator (MIT, ppy Pty Ltd).
export function autoplayFrames({ notes, keys: keyCount }) {
  const nextStarts = new Array(keyCount).fill(Infinity);
  const points = [];
  for (let i = notes.length - 1; i >= 0; i--) {
    const { column, time, end, isHold } = notes[i];
    const releaseDelay = isHold ? 1 : 20;
    const gap = nextStarts[column] - end;
    const release =
      end > time ? end : end + (gap > releaseDelay ? releaseDelay : gap * 0.9);
    points.push(
      { time, column, delta: 1, order: i * 2 },
      { time: release, column, delta: -1, order: i * 2 + 1 },
    );
    nextStarts[column] = time;
  }
  points.sort((a, b) => a.time - b.time || a.order - b.order);

  const held = new Int32Array(keyCount);
  const frames = [];
  let keys = 0;
  for (let i = 0; i < points.length;) {
    const { time } = points[i];
    const before = keys;
    let released = 0;
    do {
      const { column, delta } = points[i++];
      const bit = 1 << column;
      held[column] += delta;
      if (held[column]) keys |= bit;
      else {
        keys &= ~bit;
        released |= bit;
      }
    } while (points[i]?.time === time);
    // A single bitmask cannot represent a release and new press on the same lane.
    const retriggered = before & released & keys;
    if (retriggered) frames.push({ time, keys: keys & ~retriggered });
    frames.push({ time, keys });
  }
  return frames;
}

export function createAutoplayReplay({ map, hash }) {
  const frames = autoplayFrames(map);
  return {
    autoplay: true,
    client: "lazer",
    hash,
    player: "osu!topus",
    mods: 0,
    modList: [{ acronym: "AT" }],
    life: [],
    frames,
    endTime: frames[frames.length - 1].time,
  };
}
