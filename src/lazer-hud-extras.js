import { grade, JUDGEMENTS, upperBound } from "./format.js";
import { lazerRank } from "./lazer-score.js";
import { maniaPerformance, timedManiaDifficulty } from "./lazer-performance.js";
import { formatAccuracy } from "./replay-score.js";
import { roundToEven } from "./stable-score.js";

const beatmapFields = [
  "CircleSize",
  "HPDrain",
  "Accuracy",
  "ApproachRate",
  "StarRating",
  "Title",
  "Artist",
  "DifficultyName",
  "Creator",
  "Length",
  "RankedStatus",
  "BPM",
  "Source",
  "MaxPP",
];
const scoreFields = [
  "Username",
  "TotalScore",
  "MaxCombo",
  "Accuracy",
  "Date",
  "PP",
  "Rank",
  "Mods",
];
const fieldName = (names, value, fallback) => names[value ?? fallback] || value;
const hitNames = ["Perfect", "Great", "Good", "Ok", "Meh", "Miss"];
const replace = (template, fields) =>
  template.replace(/\{(\w+)\}/g, (_, name) => fields[name] ?? "");

export function lazerHudRank(model, state, stats) {
  return model.scoringMode === "lazer"
    ? lazerRank(stats.counts, state.accuracy, model.mods)
    : grade({ counts: stats.counts, mods: model.replay.mods });
}

export function prepareHudExtras(model) {
  const { map, replay, simulation, effects } = model;
  const rate = effects.rate;
  const timing = (map.timing || []).filter(
    (point) => point.uninherited && point.beatLength > 0,
  );
  const presses = simulation.inputs
    .reduce(
      (points, lane) =>
        points.concat(lane.filter(({ down }) => down).map(({ time }) => time)),
      [],
    )
    .sort((a, b) => a - b);
  let count = 0;
  let mean = 0;
  let squares = 0;
  const errors = [];
  for (const { time, result, error } of simulation.hits) {
    if (!result || !Number.isFinite(error)) continue;
    const delta = error / rate - mean;
    mean += delta / ++count;
    squares += delta * (error / rate - mean);
    errors.push({ time, value: roundToEven(Math.sqrt(squares / count) * 10) });
  }
  let attributes;
  return (time, state, stats, pp) => {
    const current =
      timing[Math.max(0, upperBound(timing, time, (point) => point.time) - 1)];
    const bpm = current ? (60000 * rate) / current.beatLength : 0;
    const unstableRate =
      errors[upperBound(errors, time, (point) => point.time) - 1]?.value;
    const clicks =
      upperBound(presses, time) - upperBound(presses, time - 1000 * rate);
    return {
      bpm: `${Math.round(bpm)} BPM`,
      cps: `${clicks} CPS`,
      ur: `${unstableRate ?? 0} UR`,
      urValid: unstableRate !== undefined,
      rank: () => lazerHudRank(model, state, stats),
      attribute(kind, settings) {
        const score = kind === "scoreAttribute";
        const list = score ? scoreFields : beatmapFields;
        const field = fieldName(list, settings.attribute, score ? 0 : 4);
        if (typeof field !== "string") return "";
        if (
          !score &&
          (field === "StarRating" || field === "MaxPP") &&
          !attributes
        ) {
          const timed = timedManiaDifficulty(map.notes, map.keys, rate);
          attributes = timed[timed.length - 1];
        }
        const stars = attributes?.stars ?? 0;
        const metadata = map.metadata;
        const fields = score
          ? {
              Username: replay.player,
              TotalScore: state.score.toLocaleString(),
              MaxCombo: `${stats.maxCombo.toLocaleString()}x`,
              Accuracy: formatAccuracy(state.accuracy, model.scoringMode),
              Date: replay.date?.toLocaleDateString(),
              PP: pp === undefined ? "-" : `${pp}pp`,
              Rank: lazerHudRank(model, state, stats),
              Mods: model.mods.map(({ acronym }) => acronym).join(", "),
            }
          : {
              CircleSize: map.keys,
              HPDrain: map.hp,
              Accuracy: map.od,
              ApproachRate: map.ar,
              StarRating: (Math.floor(stars * 100) / 100).toFixed(2),
              Title: metadata.Title,
              Artist: metadata.Artist,
              DifficultyName: metadata.Version,
              Creator: metadata.Creator,
              Source: metadata.Source,
              Length: `${Math.round((map.last - map.first) / rate / 1000)}s`,
              BPM: Math.round(bpm),
              MaxPP: Math.round(
                maniaPerformance(
                  stars,
                  320 * map.notes.length,
                  map.notes.length,
                ),
              ),
            };
        if (score) {
          for (const [index, name] of hitNames.entries()) {
            fields[name] = stats.counts[JUDGEMENTS[index]] || 0;
            fields[`${name}Label`] = name;
          }
        }
        return replace(settings.template ?? "{Label}: {Value}", {
          ...fields,
          Label: field.replace(/([a-z])([A-Z])/g, "$1 $2"),
          Value: fields[field],
        });
      },
    };
  };
}
