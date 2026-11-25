import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import lzma from "lzma";
import { zipSync } from "fflate";
import { pcmWave } from "../src/audio.js";
import { framePacing } from "../src/diagnostics.js";
import { readVideoSettings, videoFrameTime } from "../src/export-settings.js";
import {
  checksum,
  makeScrollMap,
  parseBeatmap,
  readBeatmapArchive,
} from "../src/beatmap.js";
import {
  accuracy,
  grade,
  parseFrames,
  readReplay,
  SCORE_V2,
} from "../src/format.js";
import { simulate } from "../src/judgement.js";
import { drawHitErrorMeter } from "../src/hit-error-meter.js";
import { ReplayRenderer } from "../src/renderer.js";
import { prepareReplayEffects } from "../src/replay-effects.js";
import { samples } from "../src/samples.js";
import { Skin } from "../src/skin.js";
import { loadSkinDisplay, skinNumber } from "../src/skin-display.js";
import { stableHitWindows } from "../src/stable-judgement.js";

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
const replayDirectory = new URL("tests/", workspace);

function loadFixture(index) {
  const file = readdirSync(replayDirectory).find((entry) =>
    entry.includes(fixtures[index].name),
  );
  const replay = readReplay(
    readFileSync(new URL(encodeURIComponent(file), replayDirectory)),
  );
  return { ...replay, ...parseFrames(lzma.decompress(replay.compressed)) };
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
      const { map, audio, background } = readBeatmapArchive(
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
    scrollSpeed: 1,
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
  assert.equal(settings.totalFrames, 150);
  assert.equal(videoFrameTime(settings, 0), -50);
  assert.equal(videoFrameTime(settings, 60), 700);
  assert.equal(videoFrameTime(settings, 120), 1450);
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

test("hit error meter draws a blue central band covering the 300 window", () => {
  const bands = [];
  const context = {
    canvas: { width: 612, height: 58 },
    clearRect() {},
    fillRect(x, y, width, height) {
      bands.push([this.fillStyle, x, y, width, height]);
    },
  };
  drawHitErrorMeter(context, stableHitWindows(8, 0), [], 0, 0, 1);
  assert.deepEqual(bands, [
    ["#daae46", 0, 22, 612, 14],
    ["#57e313", 58, 22, 496, 14],
    ["#32bce7", 210, 22, 193, 14],
  ]);
});
