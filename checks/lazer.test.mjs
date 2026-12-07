import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import lzma from "lzma";
import { zipSync } from "fflate";
import { argonStage } from "../src/argon-stage.js";
import { prepareArgonCombo, prepareArgonKeys } from "../src/argon-hud.js";
import { readBeatmapArchive } from "../src/beatmap.js";
import { parseFrames, readReplay } from "../src/format.js";
import { legacyLazerMeterSize } from "../src/hit-error-meter.js";
import { simulate } from "../src/judgement.js";
import { lazerHitWindows } from "../src/lazer-judgement.js";
import { prepareLegacyCombo } from "../src/lazer-combo.js";
import { prepareBreakPeriods } from "../src/lazer-break.js";
import { prepareLazerHealth } from "../src/lazer-health.js";
import { lazerBeatmap, rateMod, replayMods } from "../src/lazer-mods.js";
import { orderLazerMods } from "../src/lazer-mod-icons.js";
import { lazerModGap, lazerModTop } from "../src/lazer-mod-flow.js";
import { lazerStarRating } from "../src/lazer-colour.js";
import { resultTiming } from "../src/lazer-results.js";
import { parseLazerSkin } from "../src/lazer-skin.js";
import { readLazerScoreInfo } from "../src/lazer-score.js";
import {
  argonDensityTiers,
  progressPose,
  songDensity,
} from "../src/lazer-song-progress.js";
import {
  prepareManiaPerformance,
  timedManiaDifficulty,
} from "../src/lazer-performance.js";
import { formatAccuracy, replayScore } from "../src/replay-score.js";
import { ReplayRenderer } from "../src/renderer.js";
import { Skin } from "../src/skin.js";
import { trianglesStage } from "../src/triangles-stage.js";
import { lazerScrollSpeed, stableScrollSpeed } from "../src/scroll-speed.js";

const mod = (acronym, settings) => ({ acronym, settings });
const note = (id, time, end = time, column = 0) => ({ id, time, end, column });
const map = { keys: 4, od: 5, notes: [note(0, 1000, 1500), note(1, 2000)] };
const input = (pairs, modList = []) => ({
  client: "lazer",
  modList,
  mods: 0,
  frames: pairs.map(([time, keys]) => ({ time, keys })),
});

test("lazer break overlays honour chart boundaries and sample reproducibly after seeking", () => {
  const at = prepareBreakPeriods([
    { start: 1000, end: 1649 },
    { start: 3000, end: 7250 },
  ]);
  assert.equal(at(1200), null);
  assert.equal(at(3000).opacity, 0);
  assert.equal(at(3250).seconds, 4);
  const middle = at(5100);
  assert.equal(middle.opacity, 1);
  assert.equal(middle.spread, 1);
  assert.ok(middle.fraction < at(4500).fraction);
  assert.equal(at(7000).fraction, 0);
  assert.ok(at(7000).opacity < 1);
  assert.equal(at(7250), null);
  assert.deepEqual(at(5100), middle);
});

test("lazer health glow flashes on hits, coalesces simultaneous hits and decays on the replay clock", () => {
  const at = prepareLazerHealth(
    [
      { time: 100, result: 320 },
      { time: 100, result: 300 },
      { time: 280, result: 200 },
      { time: 300, result: 0 },
    ],
    2,
  );
  assert.equal(at(99).flash, 0);
  assert.equal(at(160).flash, 1);
  assert.equal(at(200).glow, 0.65);
  assert.equal(at(300).miss, 300);
  assert.ok(at(380).glow > at(200).glow);
  assert.equal(at(1600).glow, 0.6);
  assert.equal(at(200).glow, 0.65);
});

test("lazer built-in skin exports recover their fallback HUD and Triangles columns", () => {
  const builtin = (type) =>
    parseLazerSkin(
      JSON.stringify({
        InstantiationInfo: `osu.Game.Skinning.${type}, osu.Game`,
      }),
    );
  assert.equal(builtin("DefaultLegacySkin").theme, "classic");
  assert.equal(builtin("RetroSkin").theme, "retro");
  const triangles = builtin("TrianglesSkin");
  assert.equal(triangles.theme, "triangles");
  assert.ok(
    triangles.hud.some(
      ({ type }) => type === "TrianglesPerformancePointsCounter",
    ),
  );
  const stage = trianglesStage(
    { columns: [{}, {}, {}, {}, {}] },
    (480 * 16) / 9,
  );
  assert.equal(stage.columns[0].width, 50);
  assert.equal(stage.columns[2].width, 43.75);
  assert.deepEqual(stage.columns[2].accent, [0, 48, 63]);
  assert.ok(Math.abs((stage.start + stage.end) / 2 - (480 * 8) / 9) < 1e-9);
});

test("lazer mod artwork follows native type ordering and canonicalises Score V2", () => {
  assert.deepEqual(
    orderLazerMods([
      mod("Score V2"),
      mod("MR"),
      mod("HD"),
      mod("NF"),
      mod("AT"),
      mod("CL"),
    ]).map(({ acronym }) => acronym),
    ["NF", "HD", "CL", "MR", "AT", "SV2"],
  );
});

test("lazer mod spacing opens at replay entry, collapses at each rate and docks beneath the HUD", () => {
  const first = 10000;
  for (const rate of [0.75, 1, 1.5]) {
    const entry = first - 2200;
    assert.equal(lazerModGap(entry, first, rate), 5);
    assert.equal(lazerModGap(entry + 1200 * rate, first, rate), 5);
    const mid = lazerModGap(entry + 1450 * rate, first, rate);
    assert.ok(mid < 5 && mid > -25);
    assert.equal(lazerModGap(entry + 1700 * rate, first, rate), -25);
    assert.equal(lazerModGap(entry, first, rate), 5);
  }
  assert.equal(lazerModTop(0), 14.0625);
  assert.equal(lazerModTop(110), 168.75);
  assert.equal(lazerModTop(900) + ((48 + 10) * 1080) / 768, 1080);
});

test("lazer star badges sample the native spectrum while flooring the displayed value", () => {
  assert.equal(lazerStarRating(6.9999).text, "6.99");
  assert.deepEqual(lazerStarRating(8.086), {
    text: "8.08",
    background: "#131078",
    foreground: "#ffd966",
  });
  assert.equal(lazerStarRating(3.3).background, "#f6f05c");
  assert.equal(lazerStarRating(3.3).foreground, "#000000bf");
  assert.equal(lazerStarRating(10.6).background, "#000000");
  assert.equal(lazerStarRating(10.6).foreground, "#ff4e6f");
});

test("lazer decodes the score-info trailer and gives it precedence over legacy fields", () => {
  const bytes = [];
  const write = (count, value) => {
    for (let i = 0; i < count; i++) {
      bytes.push(value & 255);
      value = Math.floor(value / 256);
    }
  };
  const string = (value) => {
    const data = Buffer.from(value);
    bytes.push(11, data.length, ...data);
  };
  const payload = (value) => {
    const compressed = lzma.compress(value, 1);
    write(4, compressed.length);
    bytes.push(...compressed.map((byte) => byte & 255));
  };
  write(1, 3);
  write(4, 30000019);
  string("d".repeat(32));
  string("Player");
  string("Replay");
  for (const result of [300, 100, 50, 320, 200, 0])
    write(2, result === 320 ? 1 : 0);
  write(4, 500000);
  write(2, 2);
  write(1, 1);
  write(4, 0);
  write(1, 0);
  write(8, 0);
  payload("1000|1|0|0,100|0|0|0,");
  write(8, 0);
  payload(
    JSON.stringify({
      mods: [
        mod("DT", { speed_change: 1.2 }),
        mod("DA", { overall_difficulty: 7.5 }),
      ],
      statistics: { perfect: 2 },
      maximum_statistics: { perfect: 2 },
      rank: "X",
    }),
  );
  const replay = readReplay(Uint8Array.from(bytes));
  assert.equal(replay.client, "lazer");
  const data = lzma.decompress(Buffer.from(replay.compressedScoreInfo));
  const score = { ...replay, ...readLazerScoreInfo(data, replay.counts) };
  assert.equal(rateMod(score.modList), 1.2);
  assert.equal(score.mods, 1 << 6);
  assert.deepEqual(replayScore(score, "lazer"), {
    score: 500000,
    accuracy: 1,
    counts: { 320: 2 },
    combo: 2,
    rank: "SS",
  });
});

test("lazer uses native, Classic and rate-adjusted hit windows", () => {
  assert.deepEqual(
    lazerHitWindows(5, []),
    [19.5, 49.5, 82.5, 112.5, 136.5, 173.5],
  );
  assert.equal(lazerHitWindows(5, [mod("CL")])[0], 16.5);
  assert.equal(lazerHitWindows(5, [mod("CL"), mod("SV2")])[0], 19.5);
  const da = mod("DA", { overall_difficulty: 10 });
  const dt = mod("DT", { speed_change: 1.2 });
  assert.deepEqual(
    lazerHitWindows(5, [da, dt]),
    [16.5, 40.5, 80.5, 116.5, 145.5, 189.5],
  );
});

test("lazer scores each hold end, and No Release accepts a held tail", () => {
  const replay = input(
    [
      [1000, 1],
      [2000, 0],
      [2000, 1],
      [2001, 0],
    ],
    [mod("NR")],
  );
  const sim = simulate(map, replay, "lazer");
  assert.deepEqual(
    sim.hits.map((event) => [event.phase, event.result]),
    [
      ["head", 320],
      ["tail", 320],
      ["tap", 320],
    ],
  );
  assert.equal(sim.at(Infinity).score, 900000);
  assert.equal(sim.maxCombo, 3);
});

test("lazer body break resets combo without adding an accuracy judgement", () => {
  const replay = input([
    [1000, 1],
    [1100, 0],
    [1400, 1],
    [1500, 0],
    [2000, 1],
    [2100, 0],
  ]);
  const sim = simulate(map, replay, "lazer");
  assert.deepEqual(
    sim.events.map(({ phase, result }) => [phase, result]),
    [
      ["head", 320],
      ["body", null],
      ["tail", 50],
      ["tap", 320],
    ],
  );
  assert.deepEqual(sim.statsAt(1400), { counts: { 320: 1 }, maxCombo: 1 });
  assert.equal(sim.at(1400).combo, 0);
  assert.equal(sim.at(1400).accuracy, 1);
  assert.equal(sim.maxCombo, 2);
});

test("lazer processes a key release before a new press in the same replay frame", () => {
  const chart = {
    ...map,
    notes: [note(0, 1000, 1500, 3), note(1, 1500, 1500, 0)],
  };
  const replay = input([
    [1000, 8],
    [1500, 1],
    [1550, 0],
  ]);
  const sim = simulate(chart, replay, "lazer");
  assert.deepEqual(
    sim.hits.map(({ column, phase }) => [column, phase]),
    [
      [3, "head"],
      [3, "tail"],
      [0, "tap"],
    ],
  );
});

test("lazer keeps Random seeded and applies map transforms independently of scoring", () => {
  const source = {
    ...map,
    notes: Array.from({ length: 4 }, (_, lane) => note(lane, 1000, 1500, lane)),
  };
  const shuffle = lazerBeatmap(source, [mod("RD", { seed: 42 })]);
  assert.deepEqual(
    shuffle.notes.map(({ column }) => column),
    [2, 1, 3, 0],
  );
  const other = lazerBeatmap(source, [mod("MR"), mod("HO")]);
  assert.deepEqual(
    other.notes.map(({ column }) => column),
    [3, 2, 1, 0],
  );
  assert.ok(other.notes.every(({ time, end }) => time === end));
  assert.equal(source.notes[0].end, 1500);
});

test("lazer skin archives use mania and global HUD components and keep stable skins separate", async () => {
  const layout = {
    Version: 1,
    DrawableInfo: {
      global: [{ Type: "HUD.JudgementCounterDisplay, osu.Game", Anchor: 20 }],
      mania: [
        {
          Type: "Legacy.LegacyManiaComboCounter, osu.Game.Rulesets.Mania",
          Anchor: 17,
        },
      ],
      osu: [{ Type: "HUD.ArgonComboCounter, osu.Game", Anchor: 20 }],
    },
  };
  const file = (text) => Buffer.from(text);
  const archive = zipSync({
    "folder/skin.ini": file("[General]\nName: Old"),
    "folder/skininfo.json": file(
      JSON.stringify({
        Name: "Exported",
        InstantiationInfo: "osu.Game.Skinning.LegacySkin, osu.Game",
      }),
    ),
    "folder/MainHUDComponents.json": file(JSON.stringify(layout)),
  });
  const lazer = await Skin.fromArchive(archive);
  assert.equal(lazer.name, "Exported");
  assert.equal(lazer.format, "lazer");
  assert.deepEqual(
    lazer.lazer.hud.map(({ kind }) => kind),
    ["judgements", "combo"],
  );
  const stable = await Skin.fromArchive(
    zipSync({ "skin.ini": file("[General]\nName: Old") }),
  );
  assert.equal(stable.format, "stable");
  assert.equal((await stable.stage(4, 854)).start, 136);
  const stage = await lazer.stage(4, 854);
  assert.equal((stage.start + stage.end) / 2, 427);
});

test("lazer truncates displayed accuracy before a rank threshold", () => {
  assert.equal(formatAccuracy(0.9499999, "lazer"), "94.99%");
  assert.equal(formatAccuracy(0.95, "lazer"), "95.00%");
  assert.equal(formatAccuracy(1, "lazer"), "100.00%");
  assert.equal(formatAccuracy(0.9499999, "stable"), "95.00%");
});

test("legacy mania combo samples pulse and break animation by replay time", () => {
  const comboAt = prepareLegacyCombo(
    [
      { time: 1000, combo: 1 },
      { time: 1320, combo: 2 },
      { time: 1640, combo: 0 },
    ],
    1,
  );
  assert.equal(comboAt(1000).scaleY, 1.4);
  assert.equal(comboAt(1300).scaleY, 1);
  assert.equal(comboAt(1640).burst, 2);
  assert.equal(comboAt(1740).burstScale, 2.5);
  assert.equal(comboAt(1840).burst, 0);
  assert.equal(comboAt(1320).count, 2);
});

const archivePath = ".local-samples/658081.osz";
test("Argon mania uses native stage padding, lane colours and the wider special column", () => {
  const chart = (keys) => ({
    columns: Array.from({ length: keys }, () => ({})),
  });
  const stage = argonStage(chart(4), (480 * 16) / 9, true);
  assert.equal(stage.pro, true);
  assert.equal(stage.top, 18.75);
  assert.equal(stage.hit, 392.5);
  assert.equal(stage.end - stage.start, 153.75);
  assert.deepEqual(
    stage.columns.map(({ accent }) => accent),
    [
      [255, 197, 40],
      [252, 109, 1],
      [213, 35, 90],
      [203, 60, 236],
    ],
  );
  const seven = argonStage(chart(7), (480 * 16) / 9, false);
  assert.equal(seven.columns[3].width, 2 * seven.columns[2].width);
});

test("Argon key and combo animations can be sampled after a seek", () => {
  const [keyAt] = prepareArgonKeys(
    [
      [
        { time: 100, down: true },
        { time: 230, down: false },
      ],
    ],
    1,
  );
  assert.deepEqual(keyAt(170), { count: 1, offset: 4, alpha: 1, label: 1 });
  assert.deepEqual(keyAt(480), { count: 1, offset: 0, alpha: 0.5, label: 0 });
  assert.equal(keyAt(100).count, 1);
  const comboAt = prepareArgonCombo(
    [
      { time: 100, combo: 1 },
      { time: 400, combo: 2 },
      { time: 800, combo: 0 },
    ],
    1,
  );
  assert.equal(comboAt(800).red, 1);
  assert.equal(comboAt(1050).count, 0);
  assert.equal(comboAt(399).count, 1);
});

test("lazer song progress uses playable bounds and includes sustained notes in the density", () => {
  const chart = { first: 10000, last: 20000, notes: [note(0, 10000, 16000)] };
  assert.deepEqual(progressPose(chart, 8900), {
    progress: 0,
    elapsed: "-0:02",
    remaining: "0:12",
  });
  assert.deepEqual(progressPose(chart, 16012), {
    progress: 0.6012,
    elapsed: "0:06",
    remaining: "0:04",
  });
  assert.equal(progressPose(chart, 16999).remaining, "0:04");
  assert.equal(progressPose(chart, 17000).remaining, "0:03");
  assert.equal(progressPose(chart, 20000).remaining, "0:00");
  const density = songDensity(chart);
  assert.equal(density[105], 1);
  assert.equal(density[150], 0);
  assert.deepEqual(argonDensityTiers([0, 0.19, 0.2, 0.8, 1]), [1, 1, 2, 5, 5]);
});

test("lazer's legacy meter derives its size from the largest successful hit window", () => {
  assert.ok(
    Math.abs(legacyLazerMeterSize([16, 34, 67, 97, 130, 170]).height - 19.2) <
      1e-9,
  );
  assert.equal(legacyLazerMeterSize([16, 34, 67, 97, 130, 170]).width, 208);
  assert.equal(legacyLazerMeterSize([16, 34, 67, 97, 100, 200]).width, 160);
});

test("lazer legacy assets use Classic fallbacks without changing stable assets", () => {
  const skin = new Skin("[Fonts]\nComboPrefix: combo");
  const stableFallback = new Skin();
  skin.fallback = stableFallback;
  const view = skin.lazerAssetView("lazer");
  assert.equal(view.config.fonts.get("comboprefix"), "combo");
  assert.equal(view.fallback.lazer.theme, "classic");
  assert.ok(view.fallback.files.has("scorebar-bg@2x"));
  assert.equal(view.fallback.files.has("combo-0"), false);
  assert.equal(skin.lazerAssetView("stable").fallback, stableFallback);
});

test(
  "GHOST imported in lazer 2026.1117 matches result totals from the native replay engine",
  {
    skip: !existsSync(archivePath),
  },
  () => {
    const file = readdirSync("tests/Replays").find((name) =>
      name.includes("GHOST"),
    );
    const replay = readReplay(readFileSync(`tests/Replays/${file}`));
    Object.assign(
      replay,
      parseFrames(lzma.decompress(Buffer.from(replay.compressed))),
    );
    const { map } = readBeatmapArchive(readFileSync(archivePath), replay.hash);
    assert.deepEqual(
      replayMods(replay, "lazer").map(({ acronym }) => acronym),
      ["CL"],
    );
    const sim = simulate(map, replay, "lazer");
    const score = replayScore(replay, "lazer", sim);
    assert.deepEqual(score, {
      counts: { 0: 53, 50: 25, 100: 80, 200: 273, 300: 1573, 320: 3033 },
      score: 805532,
      accuracy: 0.9508750004068256,
      combo: 779,
      rank: "S",
    });
    assert.equal(formatAccuracy(score.accuracy, "lazer"), "95.08%");
    const timing = resultTiming(sim.hits, 1);
    assert.equal(timing.bins.length, 101);
    assert.equal(timing.step, 4);
    assert.equal(timing.mean.toFixed(2), "2.14");
    assert.equal(timing.unstableRate.toFixed(2), "248.53");
    const attributes = timedManiaDifficulty(map.notes, map.keys, 1);
    assert.ok(
      Math.abs(attributes[attributes.length - 1].stars - 6.64065338840349) <
        1e-12,
    );
    const ppAt = prepareManiaPerformance({
      map,
      simulation: sim,
      mods: replayMods(replay, "lazer"),
      effects: { rate: 1 },
    });
    assert.deepEqual(
      [25000, 50000, 66000, 69000, 74000, 242500].map(ppAt),
      [110, 309, 363, 364, 357, 362],
    );
    assert.equal(ppAt(25000), 110);

    const renderer = new ReplayRenderer(null, {
      surface: { clearTextures() {} },
    });
    const assets = { stage: { bottom: [] } };
    const model = {
      map,
      replay,
      simulation: sim,
      scoringMode: "lazer",
      effects: { rate: 1 },
    };
    renderer.set(model, assets);
    assert.equal(renderer.scrollSettings.value, 28);
    assert.deepEqual(
      renderer.scrollSettings,
      stableScrollSpeed(replay, renderer.scroll.baseBeat, 1),
    );
    renderer.set({ ...model, replay: { ...replay, client: "lazer" } }, assets);
    assert.equal(renderer.scrollSettings.value, 28);
    assert.deepEqual(renderer.scrollSettings, lazerScrollSpeed(1));
  },
);
