// Mania difficulty and performance calculation adapted from osu! (ppy Pty Ltd, MIT).
import { upperBound } from "./format.js";
import { roundToEven } from "./stable-score.js";

// Preserve lazer's legacy ordering within chords. In particular, the first
// object is excluded from strain, so a stable sort can change the result.
function legacyOrder(notes) {
  const sorted = notes.map((note) => ({
    ...note,
    sortTime: roundToEven(note.time),
  }));
  const swap = (a, b) => {
    [sorted[a], sorted[b]] = [sorted[b], sorted[a]];
  };
  const sort = (left, right) => {
    if (left >= right) return;
    let low = left;
    let high = right;
    const middle = (low + high) >>> 1;
    if (sorted[low].sortTime > sorted[middle].sortTime) swap(low, middle);
    if (sorted[low].sortTime > sorted[high].sortTime) swap(low, high);
    if (sorted[middle].sortTime > sorted[high].sortTime) swap(middle, high);
    const pivot = sorted[middle].sortTime;
    while (low <= high) {
      while (sorted[low].sortTime < pivot) low++;
      while (sorted[high].sortTime > pivot) high--;
      if (low > high) break;
      if (low < high) swap(low, high);
      low++;
      high--;
    }
    sort(left, high);
    sort(low, right);
  };
  sort(0, sorted.length - 1);
  return sorted;
}

const individualDecay = (ms) => 0.125 ** (ms / 1000);
const overallDecay = (ms) => 0.3 ** (ms / 1000);

export function timedManiaDifficulty(notes, keys, rate) {
  const sorted = legacyOrder(notes);
  const peaks = [];
  const previousByColumn = Array(keys).fill(null);
  const strains = Array(keys).fill(0);
  let index = 1;
  let highest = 0;
  let overall = 1;
  let sectionPeak = 0;
  let sectionEnd = Math.ceil((sorted[1]?.time ?? 0) / rate / 400) * 400;
  let stars = 0;
  return notes.map(({ end }) => {
    const startIndex = index;
    while (index < sorted.length && sorted[index].end <= end) {
      const { time, end, column } = sorted[index];
      const start = time / rate;
      const stop = end / rate;
      const previous = sorted[index - 1].time / rate;
      const delta = (time - sorted[index - 1].time) / rate;
      while (start > sectionEnd) {
        if (sectionPeak > 0)
          peaks.splice(
            upperBound(peaks, -sectionPeak, (peak) => -peak),
            0,
            sectionPeak,
          );
        sectionPeak =
          highest * individualDecay(sectionEnd - previous) +
          overall * overallDecay(sectionEnd - previous);
        sectionEnd += 400;
        if (sectionPeak < Number.EPSILON && start > sectionEnd) {
          sectionEnd = Math.ceil(start / 400) * 400;
          break;
        }
      }
      let factor = 1;
      let overlapping = false;
      let closest = stop - start;
      for (const note of previousByColumn) {
        if (!note) continue;
        const priorStop = note.end / rate;
        if (start - note.time / rate > 1) {
          if (priorStop - stop > 1) factor = 1.25;
          if (priorStop - start > 1 && stop - priorStop > 1) overlapping = true;
        }
        closest = Math.min(closest, Math.abs(stop - priorStop));
      }
      const holdAddition = overlapping
        ? 1 / (1 + Math.exp(-0.27 * (closest - 30)))
        : 0;
      const columnTime = start - (previousByColumn[column]?.time ?? 0) / rate;
      strains[column] =
        strains[column] * individualDecay(columnTime) + 2 * factor;
      highest =
        delta <= 1 ? Math.max(highest, strains[column]) : strains[column];
      overall = overall * overallDecay(delta) + (1 + holdAddition) * factor;
      sectionPeak = Math.max(sectionPeak, highest + overall);
      previousByColumn[column] = sorted[index++];
    }
    if (index !== startIndex) {
      let value = 0;
      let weight = 1;
      let inserted = false;
      for (const peak of peaks) {
        if (!inserted && sectionPeak >= peak) {
          value += sectionPeak * weight;
          weight *= 0.9;
          inserted = true;
        }
        value += peak * weight;
        weight *= 0.9;
        if (weight < Number.EPSILON) break;
      }
      if (!inserted) value += sectionPeak * weight;
      stars = value * 0.018;
    }
    return { time: end, stars };
  });
}

function starsAt(attributes, time) {
  // Match the timed attribute lookup in PerformancePointsCounter.
  let low = 0;
  let high = attributes.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const point = attributes[middle];
    if (point.time === time) return point.stars;
    if (point.time < time) low = middle + 1;
    else high = middle - 1;
  }
  return attributes[Math.max(0, high)]?.stars ?? 0;
}

export function maniaPerformance(stars, earned, hits, multiplier = 1) {
  if (!hits) return 0;
  const accuracy = Math.min(1, earned / (hits * 320));
  return (
    8 *
    Math.max(stars - 0.15, 0.05) ** 2.2 *
    Math.max(0, 5 * accuracy - 4) *
    (1 + 0.1 * Math.min(1, hits / 1500)) *
    multiplier
  );
}

export function prepareManiaPerformance(model) {
  const { map, simulation, mods, effects } = model;
  const rate = effects.rate;
  const attributes = timedManiaDifficulty(map.notes, map.keys, rate);
  const notes = new Map(map.notes.map((note) => [note.id, note]));
  const multiplier =
    (mods.some(({ acronym }) => acronym === "NF") ? 0.75 : 1) *
    (mods.some(({ acronym }) => acronym === "EZ") ? 0.5 : 1);
  const transitions = [];
  const roll = (point, time) => {
    const remaining = Math.max(0, 1 - (time - point.time) / (250 * rate));
    return Math.round(
      point.value + (point.from - point.value) * remaining ** 2,
    );
  };
  let hits = 0;
  let earned = 0;
  for (const event of simulation.events) {
    const note = notes.get(event.noteId);
    if (!note) continue;
    if (event.type === "hit") {
      hits++;
      earned += event.result;
    }
    const end =
      event.phase === "tail" || event.phase === "body" ? note.end : note.time;
    const value = Math.round(
      maniaPerformance(starsAt(attributes, end), earned, hits, multiplier),
    );
    const previous = transitions[transitions.length - 1];
    if (value !== (previous?.value || 0)) {
      const from = previous ? roll(previous, event.time) : 0;
      transitions.push({ time: event.time, from, value });
    }
  }
  return (time) => {
    const point =
      transitions[upperBound(transitions, time, (point) => point.time) - 1];
    return point ? roll(point, time) : 0;
  };
}
