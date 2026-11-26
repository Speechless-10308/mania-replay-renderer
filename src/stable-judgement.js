// Stable mania rules adapted from Mania Replay Analyzer (MIT).
// https://github.com/uuUlazis/osumania-replay-analyzer
import { JUDGEMENTS, SCORE_V2 } from "./format.js";
import { scoreStableJudgements } from "./stable-score.js";

const HOLD_TICK_MS = 100;

export function stableHitWindows(od, mods) {
  const v2 = Boolean(mods & SCORE_V2);
  od = Math.fround(od);
  const difficulty = Math.max(0, Math.min(10, Math.fround(10 - od)));
  const offset = Math.fround(3 * difficulty);
  const windows = v2
    ? [
        od <= 5
          ? 19.4 - ((19.4 - 22.4) * (5 - od)) / 5
          : 19.4 + ((13.9 - 19.4) * (od - 5)) / 5,
        ...[49, 82, 112, 136, 173].map((value) => value + (-15 * (od - 5)) / 5),
      ]
    : [
        16,
        ...[34, 67, 97, 121, 158].map((value) => Math.fround(value + offset)),
      ];
  return windows.map((value, index) => {
    if (v2 && index === 5) return Math.trunc(value);
    if (mods & 16) value /= 1.4;
    else if (mods & 2) value *= 1.4;
    if (mods & 64) value *= 1.5;
    else if (mods & 256) value *= 0.75;
    return Math.trunc(value);
  });
}

function tapResult(error, windows) {
  const index = windows
    .slice(0, 5)
    .findIndex((limit) => Math.abs(error) <= limit);
  return index < 0 ? 0 : JUDGEMENTS[index];
}

function combinedHoldResult(note, tailError, windows) {
  const [perfect, great, good, ok, meh] = windows;
  const headError =
    note.press < note.time - meh
      ? Math.abs(note.end - 1 - note.time)
      : Math.abs(note.press - note.time);
  const combined = headError + tailError;
  // Stable checks the 50 window for a recorded release. An automatic
  // judgement while still held uses the elapsed tail error in the combined grade.
  if (!note.held && tailError > meh) return 0;
  const index = [perfect * 1.2, great * 1.1, good, ok].findIndex(
    (limit, i) =>
      headError <= limit &&
      combined <= [perfect * 2.4, great * 2.2, good * 2, ok * 2][i],
  );
  const result = index < 0 ? 50 : JUDGEMENTS[index];
  return note.broken ? Math.min(result, 200) : result;
}

function activeStart(notes, key) {
  // Stable searches the start-ordered object list using end times for this bound.
  let low = 0;
  let high = notes.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const end = notes[middle].end;
    if (end === key) return middle;
    if (end < key) low = middle + 1;
    else high = middle - 1;
  }
  return low;
}

function closeSpan(note, now) {
  const span = note.spans[note.spans.length - 1];
  if (span && span[1] === Infinity) span[1] = now;
}

export function judgeStable(notes, frames, keys, od, mods, end = Infinity) {
  const v2 = Boolean(mods & SCORE_V2);
  const windows = stableHitWindows(od, mods);
  const [, , , ok, meh, early] = windows;
  const objects = notes.map((note) => ({
    ...note,
    hold: note.end !== note.time,
    held: false,
    press: 0,
    release: 0,
    headJudged: false,
    headMiss: false,
    lastTick: -1,
    broken: false,
    dimmed: false,
    judged: false,
    removeAt: Infinity,
    spans: [],
  }));
  const lookback =
    objects.reduce((max, note) => Math.max(max, note.end - note.time), 1000) +
    400;
  const events = [];
  const perfectRequired = Boolean(mods & (1 << 14));
  let previousKeys = 0;

  function emit(note, now, result, error, type = "hit", phase = "tap") {
    if (perfectRequired && type === "hit" && phase !== "head" && result < 300) {
      result = 0;
    }
    events.push({
      time: now,
      noteId: note.id,
      noteTime: note.time,
      column: note.column,
      result,
      error,
      type,
      phase,
    });
  }

  function judgeHead(note, now) {
    note.headMiss = false;
    if (!note.headJudged && !note.broken) {
      const error = note.held ? note.press - note.time : null;
      const result = error === null ? 0 : tapResult(error, windows);
      note.headMiss = result === 0;
      emit(note, now, result, error, "hit", "head");
    }
    note.headJudged = true;
  }

  function resolve(note, now) {
    if (!note.hold) {
      const error = note.held ? note.press - note.time : null;
      const result = error === null ? 0 : tapResult(error, windows);
      note.judged = true;
      if (result > 50) note.removeAt = now;
      emit(note, now, result, error);
      return;
    }
    note.lastTick = -1;
    note.dimmed = note.headMiss || (!note.held && now > note.time + meh);
    if (now < note.time + meh && note.press === 0) return;
    if (now < note.end - meh) {
      if (!note.held) {
        note.broken = true;
        emit(note, now, null, null, "break", "body");
      }
      return;
    }
    if (note.held && now < note.end + meh) return;
    const error = (v2 || !note.held ? note.release : now) - note.end;
    let result = v2
      ? tapResult(Math.fround(Math.fround(Math.abs(error)) / 1.5), windows)
      : combinedHoldResult(note, Math.abs(error), windows);
    if (v2 && (note.broken || !note.headJudged)) result = Math.min(50, result);
    note.judged = true;
    closeSpan(note, now);
    if (result && !note.broken) note.removeAt = now;
    emit(
      note,
      now,
      result,
      result || note.release ? error : null,
      "hit",
      "tail",
    );
  }

  const selected = new Array(keys);
  function selectScoreV2Notes(first, last, now) {
    selected.fill(null);
    let decided = 0;
    for (let i = last; i >= first; --i) {
      const note = objects[i];
      const bit = 1 << note.column;
      if (decided & bit) continue;
      if (!note.judged) {
        const next = selected[note.column];
        if (!next || now < note.time) {
          selected[note.column] = note;
          continue;
        }
        const limit =
          Math.min(note.time + meh, next.time - 1) +
          Math.max(0, next.time - note.time - 2 * meh);
        if (now <= limit) selected[note.column] = note;
      }
      decided |= bit;
    }
  }

  function update(now, mask) {
    const first = activeStart(objects, now - lookback);
    let last = first;
    // Include the first object with a start beyond the lookahead.
    while (last < objects.length - 1 && objects[last].time <= now + 300) last++;
    if (v2 && first < objects.length) selectScoreV2Notes(first, last, now);
    let consumed = 0;
    for (let i = first; i <= last && i < objects.length; ++i) {
      const note = objects[i];
      const bit = 1 << note.column;
      if (note.judged) {
        if (!v2 && note.time > now) consumed |= bit;
      } else if (!(consumed & bit) && now >= note.time - early) {
        if (v2 && note.hold && !note.headJudged && now >= note.time + ok) {
          judgeHead(note, now);
        }
        // A late automatic judgement is checked before a key edge at the same time.
        const late = v2 && note.hold ? ok * 1.5 : ok;
        if (Math.fround(now) >= Math.fround(Math.fround(note.end) + late)) {
          resolve(note, now);
        } else if (mask & bit) {
          if (!(previousKeys & bit)) {
            if (v2 && selected[note.column] !== note) continue;
            if (note.hold && note.held) continue;
            consumed |= bit;
            note.press = now;
            note.held = true;
            if (note.hold) {
              note.lastTick = now;
              note.spans.push([now, Infinity]);
              if (v2) judgeHead(note, now);
            } else {
              resolve(note, now);
            }
          } else if (note.hold && note.held) {
            consumed |= bit;
            if (
              !v2 &&
              note.lastTick !== -1 &&
              now >= note.time &&
              now <= note.end &&
              now - note.lastTick >= HOLD_TICK_MS
            ) {
              note.lastTick += HOLD_TICK_MS;
              emit(note, now, null, null, "tick", "body");
            }
          }
        } else if (note.hold) {
          if (note.held) {
            note.held = false;
            note.release = now;
            closeSpan(note, now);
            resolve(note, now);
          } else if (!note.dimmed) {
            resolve(note, now);
          }
        }
      }
    }
    previousKeys = mask;
  }

  const keyMask = (1 << keys) - 1;
  let lastFrame = -Infinity;
  for (const { time, keys: mask } of frames) {
    if (time > end) continue;
    update(time, mask & keyMask);
    lastFrame = time;
  }
  const remaining = objects
    .filter((note) => !note.judged)
    .map((note) => ({
      note,
      deadline: Math.max(
        lastFrame,
        note.end +
          (v2 && note.hold ? Math.ceil(ok * 1.5) : note.held ? meh : ok),
      ),
    }))
    .sort((a, b) => a.deadline - b.deadline);
  for (const { note, deadline } of remaining) {
    if (deadline > end) break;
    if (v2 && note.hold) judgeHead(note, deadline);
    resolve(note, deadline);
  }

  // A failed run still earns points against the full beatmap.
  const { counts, maxCombo } = scoreStableJudgements(events, objects, mods, v2);
  objects.forEach(({ removeAt, spans }, index) =>
    Object.assign(notes[index], { removeAt, spans }),
  );
  // Scoring uses file order. Seeking uses chronological order.
  events.sort((a, b) => a.time - b.time);
  return { events, counts, maxCombo };
}
