import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import lzma from "lzma";
import { zipSync } from "fflate";
import { pcmWave } from "../src/audio.js";
import { ReplayClock } from "../src/clock.js";
import {
  failureAudio,
  failureFallTime,
  resultsRevealTime,
  resultsTransitionOpacity,
  resultsTransitionTime,
} from "../src/results-transition.js";
import { framePacing } from "../src/diagnostics.js";
import { readVideoSettings, videoFrameTime } from "../src/export-settings.js";
import {
  checksum,
  makeScrollMap,
  parseBeatmap,
  readBeatmapArchive,
  readBeatmapFolder,
} from "../src/beatmap.js";
import {
  accuracy,
  grade,
  MODS,
  parseFrames,
  readReplay,
  SCORE_V2,
} from "../src/format.js";
import { simulate } from "../src/judgement.js";
import {
  drawHitErrorMeter,
  prepareHitErrorArrow,
} from "../src/hit-error-meter.js";
import { ReplayRenderer } from "../src/renderer.js";
import {
  rankingAccuracy,
  rankingCombo,
  rankingHitPosition,
  rankingNumberOptions,
  rankingNumberOrigin,
  rankingScore,
} from "../src/ranking-layout.js";
import { prepareReplayEffects } from "../src/replay-effects.js";
import { noteSamples, replaySampleEvents } from "../src/replay-sounds.js";
import { samples } from "../src/samples.js";
import { Skin, skinFolderAssets } from "../src/skin.js";
import {
  loadSkinDisplay,
  numberGlyphs,
  skinNumber,
} from "../src/skin-display.js";
import { stableHitWindows } from "../src/stable-judgement.js";
import {
  lazerScrollSpeed,
  scrollScale,
  stableScrollSpeed,
} from "../src/scroll-speed.js";

const fixtures = [
  {
    name: "GHOST",
    score: 832891,
    combo: 782,
    accuracy: "95.91",
    counts: [2900, 1548, 274, 63, 7, 59],
  },
  {
    name: "Yoru",
    score: 900640,
    combo: 1985,
    accuracy: "97.60",
    counts: [11349, 5512, 643, 55, 34, 47],
  },
];

const workspace = new URL("../", import.meta.url);
const replayDirectories = ["tests/Replays/", "tests/"].map(
  (path) => new URL(path, workspace),
);

function loadFixture(index) {
  for (const directory of replayDirectories) {
    if (!existsSync(directory)) continue;
    const file = readdirSync(directory).find(
      (entry) => entry.endsWith(".osr") && entry.includes(fixtures[index].name),
    );
    if (!file) continue;
    const replay = readReplay(
      readFileSync(new URL(encodeURIComponent(file), directory)),
    );
    return { ...replay, ...parseFrames(lzma.decompress(replay.compressed)) };
  }
  throw new Error(`缺少 ${fixtures[index].name} 样例回放。`);
}

fixtures.forEach((fixture, index) => {
  test(`${fixture.name} replay metadata and input frames`, () => {
    const replay = loadFixture(index);
    assert.equal(replay.player, "MyAngelSparkle");
    assert.equal(replay.hash, samples[index].hash);
    assert.equal(replay.score, fixture.score);
    assert.equal(replay.combo, fixture.combo);
    assert.equal(grade(replay), "S");
    assert.equal(
      (accuracy(replay.counts, Boolean(replay.mods & SCORE_V2)) * 100).toFixed(
        2,
      ),
      fixture.accuracy,
    );
    assert.deepEqual(
      [320, 300, 200, 100, 50, 0].map((key) => replay.counts[key]),
      fixture.counts,
    );
    assert(replay.frames.length > 9000);
    assert(replay.frames.every((frame) => frame.keys < 16));
  });

  const archive = new URL(
    `.local-samples/${samples[index].setId}.osz`,
    workspace,
  );
  test(
    `${fixture.name} recorded input drives the matching archive`,
    { skip: !existsSync(archive) },
    () => {
      const replay = loadFixture(index);
      const { map, audio, background, sounds } = readBeatmapArchive(
        readFileSync(archive),
        replay.hash,
      );
      assert.equal(Number(map.metadata.BeatmapID), samples[index].beatmapId);
      assert.equal(map.keys, 4);
      assert(audio.length > 0);
      assert(background.length > 0);
      // Feed only decoded inputs and mods. Recorded totals are assertions below.
      const { frames, judgementFrames, mods, life } = replay;
      const simulated = simulate(map, { frames, judgementFrames, mods, life });
      assert.equal(
        simulated.hits.length,
        fixture.counts.reduce((total, count) => total + count),
      );
      assert.equal(simulated.maxCombo, fixture.combo);
      assert.equal(simulated.at(Infinity).score, fixture.score);
      assert.equal(
        (simulated.at(Infinity).accuracy * 100).toFixed(2),
        fixture.accuracy,
      );
      assert.deepEqual(
        [320, 300, 200, 100, 50, 0].map((key) => simulated.counts[key] || 0),
        fixture.counts,
      );
      if (index === 1) {
        assert.equal(simulated.at(4330).combo, 123);
        assert.equal(simulated.at(4330).keys, 12);
        const { events } = replaySampleEvents({
          map,
          simulation: simulated,
          hitWindows: stableHitWindows(map.od, mods),
          soundFiles: sounds,
          effects: { bursts: [] },
        });
        const restPresses = events.filter(
          ({ time }) => time >= 278100 && time < 278750,
        );
        assert.deepEqual(
          restPresses.map(({ time }) => time),
          [
            278168, 278172, 278237, 278237, 278513, 278513, 278575, 278575,
            278697, 278697,
          ],
        );
        assert(
          restPresses.every(
            ({ sources, gain }) =>
              sources[0] === sounds.get("normal-hitnormal.wav") && gain === 0.5,
          ),
        );
      }
    },
  );
});

const mapText = `osu file format v14
[General]
AudioFilename: test.mp3
Mode: 3
[Difficulty]
CircleSize: 4
OverallDifficulty: 8
[Events]
0,0,"back,ground.png",0,0
[TimingPoints]
0,500,4,1,0,50,1,0
1500,-50,4,1,0,50,0,0
[HitObjects]
64,192,1000,1,0,0:0:0:0:
192,192,1500,128,0,1800:0:0:0:0:
`;

test("mania samples respect banks, map indexes, skin fallback and named replacements", async () => {
  const mapSource = mapText
    .replace("Mode: 3", "Mode: 3\nSampleSet: Soft")
    .replace("0,500,4,1,0,50,1,0", "0,500,4,0,2,50,1,0")
    .replace("1000,1,0,0:0:0:0:", "1000,1,8,0:0:0:0:")
    .concat("320,192,1850,1,8,2:3:1:25:samples/Key.ogg\n");
  const data = new TextEncoder().encode(mapSource);
  const bytes = zipSync({
    "level/test.osu": data,
    "soft-hitclap2.wav": new Uint8Array([10]),
    "level/Soft-HitClap2.WAV": new Uint8Array([11]),
    "level/normal-hitnormal.wav": new Uint8Array([12]),
    "level/Samples/key.OGG": new Uint8Array([13]),
  });
  const { map, sounds } = readBeatmapArchive(bytes, checksum(data));
  const skin = await Skin.fromArchive(
    zipSync({
      "wrapped/skin.ini": new TextEncoder().encode("[General]\nName: test"),
      "wrapped/NORMAL-HITNORMAL.ogg": new Uint8Array([20]),
      "wrapped/soft-hitclap.wav": new Uint8Array([21]),
    }),
    "test skin",
  );
  async function resolved(note) {
    return Promise.all(
      noteSamples(note, map, sounds, skin).map(async ({ sources, gain }) => [
        new Uint8Array(await (await sources[0]()).arrayBuffer())[0],
        gain,
      ]),
    );
  }
  assert.deepEqual(await resolved(map.notes[0]), [[11, 0.5]]);
  assert.deepEqual(await resolved(map.notes[1]), [[20, 0.5]]);
  assert.deepEqual(await resolved(map.notes[2]), [[13, 0.25]]);
  sounds.delete("soft-hitclap2.wav");
  assert.deepEqual(await resolved(map.notes[0]), [[21, 0.5]]);
});

test("mania plays the hit or next unhit note in the pressed lane", () => {
  const map = parseBeatmap(
    mapText
      .replace(
        "[TimingPoints]",
        'Sample,1200,0,"keysound.wav",30\n[TimingPoints]',
      )
      .replace("1000,1,0,0:0:0:0:", "1000,1,0,0:0:0:25:")
      .concat("64,192,2200,1,0,0:0:0:75:\n"),
  );
  const frames = [
    { time: 700, keys: 1 },
    { time: 720, keys: 0 },
    { time: 990, keys: 1 },
    { time: 995, keys: 0 },
    { time: 998, keys: 1 },
    { time: 1028, keys: 4 },
    { time: 1040, keys: 0 },
    { time: 1496, keys: 2 },
    { time: 1801, keys: 0 },
    { time: 1950, keys: 2 },
    { time: 1958, keys: 0 },
    { time: 2200, keys: 1 },
    { time: 2250, keys: 0 },
  ];
  const simulation = simulate(map, { frames, life: [], mods: 0 });
  const skin = new Skin(
    "",
    new Map(),
    "test",
    new Map([["normal-hitnormal.wav", () => null]]),
  );
  const result = replaySampleEvents(
    {
      map,
      simulation,
      hitWindows: stableHitWindows(map.od, 0),
      soundFiles: new Map([["keysound.wav", () => null]]),
      effects: { bursts: [] },
    },
    skin,
  );
  assert.deepEqual(
    result.events.map(({ time, gain }) => [time, gain]),
    [
      [700, 0.25],
      [990, 0.25],
      [998, 0.75],
      [1200, 0.3],
      [1496, 0.5],
      [2200, 0.75],
    ],
  );
});

const svArchive = new URL(".local-samples/2027029.osz", workspace);
test(
  "Invisible Rain reverses before the first red line and retains note spacing after both teleports",
  { skip: !existsSync(svArchive) },
  () => {
    const { map } = readBeatmapArchive(
      readFileSync(svArchive),
      samples[2].hash,
    );
    const scroll = makeScrollMap(map);
    assert.equal(scroll.reverse, true);
    assert(scroll.position(900) < scroll.position(100));
    assert(scroll.position(1356) > scroll.position(1009));
    for (const time of [44114, 110321]) {
      assert(scroll.position(time + 1) - scroll.position(time) > 1000);
      assert(scroll.position(time + 1000) - scroll.position(time + 1) < 1000);
    }
    const position = scroll.position(54400);
    const upcoming = map.notes.filter(
      ({ time }) => time > 54400 && scroll.position(time) - position < 400,
    );
    assert.deepEqual(
      upcoming.map(({ time }) => time),
      [54718, 54804, 54804],
    );
    assert(scroll.position(54804) - scroll.position(54718) > 80);
  },
);

test("archives match exact contents and load media relative to the selected map", () => {
  const data = new TextEncoder().encode(mapText);
  const bytes = zipSync({
    "nested/test.osu": data,
    "nested/Test.mp3": new Uint8Array([1]),
    "nested/back,ground.png": new Uint8Array([2]),
  });
  const { map, audio, background } = readBeatmapArchive(bytes, checksum(data));
  assert.throws(() => readBeatmapArchive(bytes, "0".repeat(32)), /MD5/);
  assert.deepEqual([...audio], [1]);
  assert.deepEqual([...background], [2]);
  assert.deepEqual(
    map.notes.map(({ column, time, end }) => [column, time, end]),
    [
      [0, 1000, 1000],
      [1, 1500, 1800],
    ],
  );
  assert.equal(makeScrollMap(map).position(1600), 1700);
});

function folderFile(path, data) {
  return Object.assign(new File([data], path.split("/").pop()), {
    webkitRelativePath: path,
  });
}

test("local beatmap folders match unmodified bytes and resolve nested and root media", async () => {
  const original = new TextEncoder().encode(mapText);
  const files = [
    folderFile("song/nested/test.osu", original),
    folderFile("song/nested/Test.mp3", new Uint8Array([1])),
    folderFile("song/back,ground.png", new Uint8Array([2])),
  ];
  const loaded = await readBeatmapFolder(files, checksum(original));
  assert.equal(loaded.map.keys, 4);
  assert.deepEqual([...loaded.audio], [1]);
  assert.deepEqual([...loaded.background], [2]);
  const edited = folderFile(
    "song/nested/test.osu",
    `${mapText}\n// re-exported`,
  );
  await assert.rejects(readBeatmapFolder([edited], checksum(original)), /MD5/);
});

test("skin folders restore nested assets using stored relative paths", async () => {
  const entries = skinFolderAssets([
    folderFile("skin/skin.ini", "[General]\nName: Folder skin"),
    folderFile("skin/mania/key@2x.png", new Uint8Array([7])),
    folderFile("skin/normal-hitnormal.wav", new Uint8Array([3])),
    folderFile("skin/readme.txt", "not a skin asset"),
  ]);
  const restored = await Skin.fromFolder(structuredClone(entries));
  assert.equal(restored.name, "Folder skin");
  assert.equal(entries.length, 3);
  assert.equal((await restored.files.get("mania/key@2x")()).size, 1);
  assert.deepEqual(
    [
      ...new Uint8Array(
        await restored.sounds.get("normal-hitnormal.wav")().arrayBuffer(),
      ),
    ],
    [3],
  );
});

test("out-of-order sentinel frames and RNG seed do not become key presses", () => {
  const parsed = parseFrames(
    "0|256|-500|0,1500|256|-500|0,-1520|0|4|0,1020|1|4|0,60|0|4|0,-12345|0|0|42,",
  );
  assert.deepEqual(parsed.frames, [
    { time: -20, keys: 0 },
    { time: 1000, keys: 1 },
    { time: 1060, keys: 0 },
  ]);
  assert.equal(parsed.seed, 42);
  assert.equal(parsed.effectiveScrollSpeed, 4);
});

test("classic and ScoreV2 use one combined hold result and two separate results respectively", () => {
  const map = parseBeatmap(mapText);
  const frames = [
    { time: 1000, keys: 1 },
    { time: 1040, keys: 0 },
    { time: 1501, keys: 2 },
    { time: 1608, keys: 2 },
    { time: 1702, keys: 2 },
    { time: 1803, keys: 0 },
  ];
  const classic = simulate(map, { frames, mods: 0, life: [] });
  const v2 = simulate(map, {
    frames,
    mods: SCORE_V2,
    life: [],
    score: 1000000,
  });
  assert.deepEqual(
    classic.hits.map((event) => event.result),
    [320, 320],
  );
  assert.deepEqual(
    v2.hits.map((event) => event.result),
    [320, 320, 320],
  );
  assert.deepEqual(
    classic.events
      .filter((event) => event.type === "tick")
      .map((event) => event.time),
    [1608, 1702],
  );
  assert(!v2.events.some((event) => event.type === "tick"));
  assert.equal(classic.maxCombo, 4);
  assert.equal(v2.maxCombo, 3);
  assert.equal(classic.at(1803).score, 1000000);
  assert.equal(v2.at(1803).score, 1000000);
});

test("reconstructed judgments and score are independent of recorded summary fields", () => {
  const map = parseBeatmap(mapText);
  const frames = [
    { time: 1000, keys: 1 },
    { time: 1010, keys: 0 },
  ];
  for (const mods of [0, SCORE_V2]) {
    const summary = simulate(map, {
      frames,
      mods,
      life: [],
      score: 0,
      combo: 33,
      counts: { 0: 99 },
    });
    const altered = simulate(map, {
      frames,
      mods,
      life: [],
      score: 999999,
      combo: 80,
      counts: { 320: 99 },
    });
    assert.deepEqual(summary.hits, altered.hits);
    assert.deepEqual(summary.at(Infinity), altered.at(Infinity));
  }
});

test("stable native tap timing excludes the late OK boundary", () => {
  const map = parseBeatmap(mapText);
  for (const mods of [0, SCORE_V2]) {
    const resultAt = (offset) =>
      simulate(map, {
        frames: [{ time: 1000 + offset, keys: 1 }],
        mods,
        life: [],
      }).hits[0].result;
    assert.equal(resultAt(102), 100);
    assert.equal(resultAt(103), 0);
    assert.equal(resultAt(-103), 100);
  }
});

test("stable ScoreV1 judges an expired held tail with its elapsed error", () => {
  const map = {
    keys: 4,
    od: 7,
    notes: [{ id: 0, column: 0, time: 1000, end: 1200 }],
  };
  const judge = (mods, ...tailFrames) =>
    simulate(map, {
      frames: [{ time: 1025, keys: 1 }, ...tailFrames, { time: 1500, keys: 0 }],
      mods,
      life: [],
    }).hits[0];
  assert.deepEqual(stableHitWindows(7, 64), [24, 64, 114, 159, 195, 250]);
  assert.deepEqual(stableHitWindows(7, 256), [12, 32, 57, 79, 97, 125]);
  const dt = judge(64, { time: 1359, keys: 0 }, { time: 1396, keys: 0 });
  assert.equal(dt.result, 200);
  assert.equal(dt.error, 196);
  assert.equal(judge(0, { time: 1331, keys: 1 }).result, 100);
  assert.equal(judge(0, { time: 1332, keys: 1 }).result, 100);
});

test("opening scroll uses the BPM and SV at the first shared offset", () => {
  const map = {
    first: 1000,
    last: 8000,
    timing: [
      { time: 2000, beatLength: 500, uninherited: true, meter: 4 },
      { time: 2000, beatLength: -50, uninherited: false },
      { time: 3000, beatLength: 250, uninherited: true, meter: 4 },
    ],
  };
  const scroll = makeScrollMap(map);
  assert.equal(scroll.position(2000) - scroll.position(1000), 1000);
  assert.equal(scroll.position(3000) - scroll.position(2000), 1000);
});

test("stable Universal speed uses 480-height units at the modded song clock", () => {
  const ht = stableScrollSpeed(
    { version: 20261022, effectiveScrollSpeed: 18.79589 },
    60000 / 227,
    0.75,
  );
  const dt = stableScrollSpeed(
    { version: 20261022, effectiveScrollSpeed: 8.024692 },
    60000 / 216,
    1.5,
  );
  assert.equal(ht.value, 32);
  assert.equal(dt.value, 26);
  assert(Math.abs(ht.recordedScale * 0.75 - 1.12) < 0.000001);
  assert(Math.abs(dt.recordedScale * 1.5 - 0.91) < 0.000001);
  assert(Math.abs(ht.scalePerStep * 0.75 - dt.scalePerStep * 1.5) < 1e-9);
});

test("recorded scroll speed takes precedence over the browser preference and default", () => {
  const recorded = stableScrollSpeed({ effectiveScrollSpeed: 12.5 }, 400, 1);
  assert.equal(scrollScale(recorded, 36), recorded.recordedScale);
  assert.equal(scrollScale(recorded, null), recorded.recordedScale);

  for (const settings of [stableScrollSpeed({}, 400, 1), lazerScrollSpeed(1)]) {
    assert.equal(scrollScale(settings, 36), 36 * settings.scalePerStep);
    assert.equal(scrollScale(settings, null), 28 * settings.scalePerStep);
  }
});

test("all displayed replay mod badges resolve to bundled skin images", async () => {
  const directory = new URL("public/default-skin/", workspace);
  const { files } = JSON.parse(
    readFileSync(new URL("manifest.json", directory)),
  );
  const skin = new Skin();
  skin.fallback = new Skin();
  skin.fallback.loadOwn = async (name) => {
    const file = files.find(
      (file) => file === `${name}.png` || file === `${name}@2x.png`,
    );
    return file && existsSync(new URL(file, directory)) ? file : undefined;
  };
  for (const [bit, label] of MODS) {
    const { modSprites } = await loadSkinDisplay(skin, 1 << bit);
    assert.equal(modSprites.length, 1, label);
    assert.equal(modSprites[0][0], label);
    assert.match(modSprites[0][1], /^selection-mod-/);
  }
});

test("skin fallback preserves custom animation sequences and explicit hidden sprites", async () => {
  const custom = new Skin();
  const fallback = new Skin();
  const originalSprite = { width: 30 };
  const frame = { width: 42 };
  fallback.loadOwn = async (name) =>
    name === "mania-hit300g" ? originalSprite : null;
  custom.loadOwn = async (name) => (name === "mania-hit300g-0" ? frame : null);
  custom.fallback = fallback;
  assert.equal(await custom.load("mania-hit300g"), originalSprite);
  assert.deepEqual(await custom.animation("mania-hit300g"), [frame]);
  assert.deepEqual(await custom.animation("none.png"), []);
  assert.equal(await custom.load("none"), null);
});

test("skin archives keep nested sprite paths and root ranking sprites distinct", async () => {
  const skin = await Skin.fromArchive(
    zipSync({
      "Skin/SKIN.INI": new TextEncoder().encode(
        "[General]\nCursorCentre: 0\n[Mania]\nKeys: 4\nColumnWidth: 70,70,70,70\nLightPosition: 510\nKeyImage0: Orbs\\Receptor@2x.png\nHit300g: Effects\\Perfect",
      ),
      "Skin/Orbs/Receptor@2x.png": Uint8Array.of(1),
      "Skin/mania-hit300g.png": Uint8Array.of(2),
      "Skin/Effects/mania-hit300g.png": Uint8Array.of(3),
    }),
    "custom",
  );
  for (const [key, byte] of [
    ["orbs/receptor@2x", 1],
    ["mania-hit300g", 2],
    ["effects/mania-hit300g", 3],
  ]) {
    const blob = skin.files.get(key)();
    assert.deepEqual(
      new Uint8Array(await blob.arrayBuffer()),
      Uint8Array.of(byte),
    );
  }

  const ranking = { width: 1, height: 1 };
  const gameplay = { width: 60, height: 30 };
  const receptor = { image: {}, width: 75, height: 187.5 };
  const body = { width: 20, height: 28 };
  skin.loadOwn = async (name) =>
    new Map([
      ["mania-hit300g", ranking],
      ["mania-hit300g-0", gameplay],
      ["mania-hit300", receptor],
      ["mania-hit300-0", gameplay],
      ["effects/perfect-0", gameplay],
      ["Orbs\\Receptor@2x.png", receptor],
      ["cursor", body],
    ]).get(name);
  skin.fallback = new Skin();
  skin.fallback.loadOwn = async (name) =>
    name === "cursormiddle" ? gameplay : null;
  const stage = await skin.stage(4);
  assert.equal(stage.columns[0].key, receptor);
  assert.equal(stage.lightY, 510);
  assert.deepEqual(stage.judgements.get(320), [gameplay]);
  assert.equal(await skin.maniaRankingSprite(320), ranking);
  assert.equal(await skin.maniaRankingSprite(300), gameplay);
  assert.deepEqual(await skin.menuCursor(), {
    body,
    middle: undefined,
    centered: false,
  });
  const calls = [];
  ReplayRenderer.prototype.drawKeys.call(
    { surface: { draw: (...args) => calls.push(args) }, rect() {} },
    stage,
    0,
  );
  const [, , y, width, height] = calls[0];
  assert.equal(width, 70);
  assert.equal(height, 187.5 / 1.6);
  assert.equal(y + height, 480);
});

test("hold bodies join the centre of the head and close when the tail passes it", () => {
  const body = { image: {}, height: 40000, width: 138 };
  const head = { image: {}, height: 128, width: 128 };
  const tail = { image: {}, height: 1, width: 128 };
  const column = {
    left: 32,
    width: 75,
    body: [body],
    head: [head],
    tail: [tail],
  };
  const stage = { hit: 200, noteHeightScale: 75, upsideDown: false };
  const note = { time: 100, end: 150, start: 100, stop: 150, spans: [] };
  const bodies = [];
  const sprites = [];
  const renderer = {
    model: { replay: { mods: 0 } },
    drawBody: (...args) => bodies.push(args),
    surface: { draw: (...args) => sprites.push(args) },
  };
  ReplayRenderer.prototype.drawNote.call(
    renderer,
    note,
    column,
    stage,
    100,
    100,
    1,
  );
  assert.deepEqual(bodies.pop().slice(3, 5), [112.5, 162.5]);
  assert.equal(sprites[1][2], 125);

  const upscroll = { ...stage, upsideDown: true };
  ReplayRenderer.prototype.drawNote.call(
    renderer,
    note,
    column,
    upscroll,
    100,
    100,
    1,
  );
  assert.deepEqual(bodies.pop().slice(3, 5), [317.5, 367.5]);

  note.spans = [[100, 175]];
  ReplayRenderer.prototype.drawNote.call(
    renderer,
    note,
    column,
    stage,
    160,
    160,
    1,
  );
  assert.equal(bodies.length, 0);
  assert.equal(sprites.length, 5);
});

test("oversized hold texture units are preserved across a crop and tile join", () => {
  const image = { width: 138, height: 40000 };
  const firstTile = { width: 138, height: 2047 };
  const secondTile = { width: 138, height: 2048 };
  const calls = [];
  const renderer = {
    bodyTiles: new WeakMap([
      [
        image,
        new Map([
          [0, firstTile],
          [2046, secondTile],
        ]),
      ],
    ]),
    surface: { draw: (...args) => calls.push(args) },
  };
  ReplayRenderer.prototype.drawBody.call(
    renderer,
    { image, height: 40000, width: 138 },
    { left: 32, bodyStyle: 3, width: 75 },
    { upsideDown: false },
    -1275,
    10,
    1,
  );
  assert.deepEqual(
    calls.map(([tile, , y, , height, , , , { region }]) => [
      tile,
      y,
      height,
      region,
    ]),
    [
      [firstTile, 0, 3.75, { start: 2040, height: 6 }],
      [secondTile, 3.75, 6.25, { start: 1, height: 10 }],
    ],
  );
});

test("stable keeps the width of an oversized percent glyph and omits its pixels", async () => {
  const skin = new Skin();
  const digit = {
    image: { naturalWidth: 32, naturalHeight: 46 },
    width: 32,
    height: 46,
  };
  const percent = {
    image: { naturalWidth: 1056, naturalHeight: 50 },
    width: 1056,
    height: 50,
  };
  skin.load = async (name) => {
    if (name === "score-percent") return percent;
    return name.startsWith("score-") ? digit : null;
  };
  const display = await loadSkinDisplay(skin, 0);
  const drawn = [];
  const canvas = {
    style: { setProperty() {}, getPropertyValue: () => "" },
    getContext: () => ({
      clearRect() {},
      drawImage: (image) => drawn.push(image),
    }),
  };
  const title = {};
  const element = {
    querySelector: (name) => (name === "canvas" ? canvas : title),
  };
  skinNumber(element, "99.54%", display);
  const stableWidth = canvas.width;
  assert.equal(title.textContent, "99.54%");
  assert.deepEqual(drawn, Array(5).fill(digit.image));
  drawn.length = 0;
  skinNumber(element, "99.54%", display, { profile: "lazer" });
  assert.equal(canvas.width, stableWidth);
  assert.equal(drawn[5], percent.image);
});

test("ranking numbers use stable anchors and keep pixels past a narrow suffix", () => {
  const zero = { width: 25, height: 30 };
  const two = { width: 25, height: 28 };
  const suffix = { width: 1, height: 1 };
  const display = {
    overlap: 10,
    stableDigits: new Map([
      ["0", zero],
      ["2", two],
      ["×", suffix],
    ]),
  };
  const { left, top, number } = rankingHitPosition(2);
  const count = numberGlyphs("02×", display, rankingNumberOptions(number));
  assert.deepEqual([left + number.x, top + number.y], [180, 459]);
  assert.deepEqual(
    count.positions.map(({ x, y }) => [x, y]),
    [
      [0, 0],
      [15, 0],
      [30, 0],
    ],
  );
  assert.equal(count.width, 31);
  assert.equal(count.paintWidth, 40);
  const score = numberGlyphs(
    "0202020",
    display,
    rankingNumberOptions(rankingScore),
  );
  assert.equal(score.width, 189);
  assert.deepEqual(rankingNumberOrigin(rankingScore, score), {
    x: 495 - (189 * rankingScore.zoom) / 2,
    y: 211.5 - (30 * rankingScore.zoom) / 2,
  });
  assert.equal(rankingCombo.y, 742.5);
  assert.equal(rankingAccuracy.y, rankingCombo.y);
});

test("stable receptors retain the pressed sprite for 80 chart milliseconds after release", () => {
  const images = [];
  const renderer = { surface: { draw: (image) => images.push(image) } };
  const key = { image: "idle", height: 20 };
  const pressed = { image: "pressed", height: 20 };
  const stage = { hit: 450, columns: [{ left: 0, width: 50, key, pressed }] };
  for (const [keys, age] of [
    [1, 100],
    [0, 79],
    [0, 80],
    [0, Infinity],
    [0, 50],
  ])
    ReplayRenderer.prototype.drawKeys.call(renderer, stage, keys, [age]);
  assert.deepEqual(images, ["pressed", "pressed", "idle", "idle", "pressed"]);
});

test("preview PCM preserves the sample clock and interleaves stereo", async () => {
  const channels = [Float32Array.of(-1, 0.5), Float32Array.of(1, 0)];
  const wave = pcmWave({
    sampleRate: 44100,
    length: 2,
    numberOfChannels: 2,
    getChannelData: (index) => channels[index],
  });
  const bytes = new DataView(await wave.arrayBuffer());
  assert.equal(wave.type, "audio/wav");
  assert.equal(bytes.getUint32(0), 0x52494646);
  assert.equal(bytes.getUint32(4, true), 44);
  assert.equal(bytes.getUint16(22, true), 2);
  assert.equal(bytes.getUint32(24, true), 44100);
  assert.equal(bytes.getUint32(40, true), 8);
  assert.deepEqual(
    [44, 46, 48, 50].map((offset) => bytes.getInt16(offset, true)),
    [-32768, 32767, 16384, 0],
  );
});

test("export uses fixed frame timestamps at the replay mod rate and rounds the result tail", () => {
  const settings = readVideoSettings(
    {
      height: "1080",
      fps: "120",
      preset: "balanced",
      start: "",
      end: "1.45",
      results: "0.25",
      bitrate: "",
      keyframe: "2",
      codec: "auto",
      audio: "on",
      hud: "on",
    },
    { begin: -50, end: 2500, rate: 1.5 },
  );
  assert.equal(settings.gameplayFrames, 120);
  assert.equal(settings.totalFrames, 225);
  assert.equal(videoFrameTime(settings, 0), -50);
  assert.equal(videoFrameTime(settings, 60), 700);
  assert.equal(videoFrameTime(settings, 120), 1450);
});

test("natural replay finish hands off the remaining song during the black transition", () => {
  const audio = new EventTarget();
  let pauses = 0;
  audio.pause = () => pauses++;
  const clock = new ReplayClock(audio);
  clock.end = 1800;
  clock.playing = true;
  clock.mediaPlaying = true;
  clock.finish();
  assert.equal(clock.time(), 1800);
  assert.equal(clock.playing, false);
  assert.equal(pauses, 0);
  assert.equal(resultsTransitionOpacity(0), 0);
  assert.equal(resultsTransitionOpacity(resultsRevealTime - 50), 1);
  assert.equal(resultsTransitionOpacity(resultsRevealTime), 1);
  assert.equal(resultsTransitionOpacity(resultsTransitionTime), 0);
  clock.seek(0);
  assert.equal(pauses, 1);
});

test("a terminal zero ends judgement and inputs at failure, with No Fail exempt", () => {
  const map = {
    keys: 1,
    od: 10,
    notes: [1000, 1200, 1400, 1600].map((time, id) => ({
      id,
      time,
      end: time,
      column: 0,
    })),
  };
  const replay = {
    mods: 0,
    life: [
      [1000, 1],
      [1297, 0],
    ],
    frames: [
      { time: 1000, keys: 1 },
      { time: 1001, keys: 0 },
      { time: 1400, keys: 1 },
    ],
  };
  const failed = simulate(map, replay);
  assert.equal(failed.failureTime, 1297);
  assert.deepEqual(
    failed.hits.map(({ noteId, time, result }) => [noteId, time, result]),
    [
      [0, 1000, 320],
      [1, 1297, 0],
    ],
  );
  assert.deepEqual(failed.counts, { 320: 1, 0: 1 });
  assert.equal(failed.maxCombo, 1);
  assert.equal(failed.at(Infinity).score, 250000);
  assert.equal(failed.at(Infinity).health, 0);
  assert.equal(failed.at(Infinity).keys, 0);
  assert.equal(failed.inputs[0].length, 2);
  const noFail = simulate(map, { ...replay, mods: 1 });
  assert.equal(noFail.failureTime, null);
  assert.equal(noFail.hits.length, 4);
  assert.equal(noFail.hits[2].result, 320);
  const recovered = simulate(map, {
    ...replay,
    life: [...replay.life, [1600, 0.2]],
  });
  assert.equal(recovered.failureTime, null);
  assert.equal(recovered.hits.length, 4);
});

test("failure animation extends an export only if it reaches the failure", () => {
  const range = { begin: 0, end: 1300, failureTime: 1300, rate: 1 };
  const fields = {
    height: "480",
    fps: "60",
    preset: "balanced",
    start: "0.3",
    end: "",
    results: "1",
    bitrate: "",
    keyframe: "2",
    codec: "auto",
  };
  const failed = readVideoSettings(fields, range);
  assert.equal(failed.gameplayFrames, 60);
  assert.equal(failed.failureFrames, 54);
  assert.equal(failed.totalFrames, 212);
  assert.equal(videoFrameTime(failed, 100), 1300);
  assert.equal(
    readVideoSettings({ ...fields, end: "1.2" }, range).failureFrames,
    0,
  );
  assert.equal(
    readVideoSettings({ ...fields, results: "0" }, range).totalFrames,
    114,
  );
  assert.deepEqual(failureAudio(0, 1.5), { rate: 1.5, offset: 0, gain: 1 });
  assert.deepEqual(failureAudio(failureFallTime / 2, 1.5), {
    rate: 0.875,
    offset: 534.375,
    gain: 0.5,
  });
  assert.deepEqual(failureAudio(failureFallTime + 10, 1.5), {
    rate: 0.25,
    offset: 787.5,
    gain: 0,
  });
});

test("1% low reports the slowest frame gaps even at a high average FPS", () => {
  assert.deepEqual(framePacing([...Array(198).fill(5), 25, 15]), {
    low: 50,
    maxGap: 25,
  });
});

test("HUD effects follow replay time through milestones, holds, and combo breaks", () => {
  const simulation = {
    notes: [
      {
        time: 10,
        end: 90,
        spans: [
          [10, 30],
          [55, 90],
        ],
      },
    ],
    hits: [{ time: 15 }, { time: 35 }],
    events: [
      { time: 1, combo: 99, score: 3000, accuracy: 1 },
      { time: 15, combo: 100, score: 3060, accuracy: 0.99 },
      { time: 50, combo: 0, score: 3060, accuracy: 0.98 },
      { time: 60, combo: 1, score: 3100, accuracy: 0.98 },
    ],
  };
  const effects = prepareReplayEffects(simulation, 1, 100);
  assert.deepEqual(
    effects.bursts.map((burst) => burst.time),
    [15],
  );
  assert.deepEqual(
    effects.bursts,
    prepareReplayEffects(simulation, 1, 100).bursts,
  );
  assert.equal(effects.comboAt(20).color, "hold");
  assert(effects.comboAt(20).holdMix > 0 && effects.comboAt(20).holdMix < 1);
  assert.deepEqual(effects.judgementAlphas, [0, 1]);
  assert.equal(effects.comboAt(40).color, "normal");
  assert.equal(effects.comboAt(53).color, "break");
  assert.equal(effects.comboAt(70).color, "hold");
  assert.equal(effects.comboAt(90).color, "normal");
  assert(effects.numbersAt(15).score < 3060);
  assert.equal(effects.numbersAt(3000).score, 3100);
  // An earlier timestamp can be queried after rendering a later frame.
  assert.equal(effects.comboAt(20).color, "hold");
});

test("mania skin parses hold tint, break tint, and combo burst side", async () => {
  const custom = new Skin(
    "[Mania]\nKeys: 4\nColourHold: 4,5,6,128\nColourBreak: 7,8,9\nComboBurstStyle: Both",
  );
  const stage = await custom.stage(4);
  assert.deepEqual(stage.comboHoldColor, [4, 5, 6, 128]);
  assert.deepEqual(stage.comboBreakColor, [7, 8, 9, 255]);
  assert.equal(stage.comboBurstStyle, "both");
});

test("hit error meter draws the 300 band and the fixed white zero marker", () => {
  const bands = [];
  const context = {
    canvas: { width: 612, height: 58 },
    clearRect() {},
    fillRect(x, y, width, height) {
      bands.push([this.fillStyle, x, y, width, height]);
    },
  };
  drawHitErrorMeter(context, stableHitWindows(8, 0), [], 0, 0, 1, null);
  assert.deepEqual(bands, [
    ["#daae46", 0, 22, 612, 14],
    ["#57e313", 58, 22, 496, 14],
    ["#32bce7", 210, 22, 193, 14],
    ["#fff", 302.5, 0, 7, 58],
  ]);
});

test("hit error arrow eases from its current position and samples independently of seeks", () => {
  const rate = 1.5;
  const at = prepareHitErrorArrow(
    [
      { time: 300, result: 0, error: -100 },
      { time: 600, result: 300, error: 50 },
      { time: 1200, result: 200, error: 90 },
      { time: 1200, result: 300, error: -30 },
      { time: 1350, result: 300, error: null },
    ],
    50,
    rate,
  );
  assert.equal(at(599), null);
  assert.equal(at(600), 0);
  assert.equal(at(900), 4.375);
  assert.equal(at(1200), 7.5);
  assert.equal(at(2400), 8.4);
  assert.equal(at(15000), at(2400));
  assert.equal(at(900), 4.375);
});
