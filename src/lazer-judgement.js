import { JUDGEMENTS, upperBound } from "./format.js";
import { hasScoreV2, rateMod } from "./lazer-mods.js";
import { scoreLazerJudgements } from "./lazer-score.js";

const releaseLenience = 1.5;

export function lazerHitWindows(od, mods) {
  const settings = new Map(
    mods.map(({ acronym, settings }) => [acronym, settings]),
  );
  const difficulty = settings.get("DA")?.overall_difficulty;
  const overall = Number.isFinite(difficulty) ? difficulty : od;
  const scale =
    rateMod(mods) *
    (settings.has("EZ") ? 1.4 : settings.has("HR") ? 1 / 1.4 : 1);
  const classic = settings.has("CL") && !hasScoreV2(mods);
  const inverse = 10 - Math.max(0, Math.min(10, overall));
  const perfect = classic
    ? 16
    : overall <= 5
      ? 22.4 - (3 * overall) / 5
      : 19.4 - (5.5 * (overall - 5)) / 5;
  const rest = [34, 67, 97, 121, 158].map(
    (window) => window + 3 * (classic ? inverse : 10 - overall),
  );
  return [perfect, ...rest].map((window) => Math.floor(window * scale) + 0.5);
}

export function judgeLazer(notes, inputs, frames, od, mods, end = Infinity) {
  const windows = lazerHitWindows(od, mods);
  const [, , , , meh, miss] = windows;
  const noRelease = mods.some(({ acronym }) => acronym === "NR");
  const rate = rateMod(mods);
  const deadline = (time) => {
    const index = upperBound(frames, time, (frame) => frame.time);
    const next = frames[index];
    const previous = frames[index - 1];
    if (!previous || !next) return { time, index: Infinity, order: 2 };

    // The lazer catch-up clock inserts 60 Hz updates between stored frames.
    // During an important section, updates near the next input wait for it.
    const step = 1000 / 60;
    const intermediate =
      previous.time + (Math.floor((time - previous.time) / step) + 1) * step;
    return intermediate < next.time &&
      (!previous.keys || next.time - intermediate > 20)
      ? { time: intermediate, index: Infinity, order: 2 }
      : { time: next.time, index, order: 2 };
  };
  const objects = notes.map((note) => ({
    ...note,
    hold: note.end > note.time,
    head: null,
    tail: null,
    broken: false,
    heldSince: null,
    removeAt: Infinity,
    spans: [],
    headDeadline: deadline(note.time + meh),
    tailDeadline: deadline(note.end + meh * releaseLenience),
    noReleaseDeadline: noRelease ? deadline(note.end) : null,
  }));
  const columns = inputs.map(() => []);
  for (const note of objects) columns[note.column].push(note);
  const events = [];
  const judge = (note, stamp, phase, result, error) => {
    const { time, index, order } = stamp;
    if (phase === "head" || phase === "tap") note.head = result;
    if (phase === "tail") note.tail = result;
    if (phase !== "head" && phase !== "body")
      note.removeAt = result ? time : time + 150 * rate;
    events.push({
      time,
      index,
      order,
      column: note.column,
      noteId: note.id,
      noteTime: note.time,
      phase,
      result,
      error,
      type: phase === "body" ? "break" : "hit",
    });
  };
  const close = (note, time) => {
    if (note.heldSince === null) return;
    note.spans.push([note.heldSince, time]);
    note.heldSince = null;
  };
  const resultFor = (error) =>
    JUDGEMENTS[windows.findIndex((window) => Math.abs(error) <= window)];
  const tail = (note, stamp, result, error) => {
    judge(
      note,
      stamp,
      "tail",
      note.head && !note.broken ? result : Math.min(50, result),
      error,
    );
    if (!result && !note.broken) judge(note, stamp, "body", null, null);
    close(note, stamp.time);
  };

  for (const [column, lane] of columns.entries()) {
    let first = 0;
    let last = 0;
    const expire = (until, frameIndex) => {
      const due = (stamp) =>
        stamp.time < until ||
        (stamp.time === until && stamp.index < frameIndex);
      for (let i = first; i < last; i++) {
        const note = lane[i];
        if (note.head === null && due(note.headDeadline))
          judge(note, note.headDeadline, note.hold ? "head" : "tap", 0, null);
        if (!note.hold || note.tail !== null) continue;
        if (noRelease && note.heldSince !== null && due(note.noReleaseDeadline))
          tail(
            note,
            {
              ...note.noReleaseDeadline,
              time: Math.max(note.noReleaseDeadline.time, note.heldSince),
            },
            320,
            0,
          );
        else if (due(note.tailDeadline)) tail(note, note.tailDeadline, 0, null);
      }
      while (
        first < last &&
        (lane[first].hold
          ? lane[first].tail !== null
          : lane[first].head !== null)
      )
        first++;
    };
    for (const { time, down, index } of inputs[column]) {
      while (last < lane.length && lane[last].time <= time + miss) last++;
      expire(time, index);
      const stamp = { time, index, order: down ? 1 : 0 };
      if (!down) {
        for (let i = first; i < last; i++) {
          const note = lane[i];
          if (note.heldSince === null) continue;
          const error = time - note.end;
          const result =
            noRelease && error >= 0 ? 320 : resultFor(error / releaseLenience);
          if (result !== undefined) tail(note, stamp, result, error);
          else {
            if (!note.broken) judge(note, stamp, "body", null, null);
            note.broken = true;
            close(note, time);
          }
        }
        continue;
      }
      for (let i = first; i < last; i++) {
        const note = lane[i];
        if (lane[i + 1] && time >= lane[i + 1].time) continue;
        const error = time - note.time;
        if (note.hold && note.tail === null && time <= note.end + meh)
          note.heldSince = time;
        if (note.head !== null) continue;
        const result = resultFor(error);
        if (result === undefined) continue;
        judge(note, stamp, note.hold ? "head" : "tap", result, error);
        if (result) {
          for (let j = first; j < i && lane[j].end < note.time; j++) {
            const previous = lane[j];
            if (previous.head === null)
              judge(previous, stamp, previous.hold ? "head" : "tap", 0, null);
            if (previous.hold && previous.tail === null)
              tail(previous, stamp, 0, null);
          }
        }
        break;
      }
    }
    last = lane.length;
    expire(end, Infinity);
    for (const note of lane) close(note, end);
  }

  events.sort(
    (a, b) =>
      a.time - b.time ||
      a.index - b.index ||
      a.order - b.order ||
      a.column - b.column,
  );
  for (const note of objects) {
    note.dimmed = note.broken || note.head === 0;
    // Visual state is sampled by span, so the same frame is rendered when seeking.
    note.judged = note.hold ? note.tail !== null : note.head !== null;
  }
  return {
    notes: objects,
    events,
    ...scoreLazerJudgements(events, objects, mods),
  };
}
