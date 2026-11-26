import assert from "node:assert/strict";
import { test } from "node:test";
import { ReplayClock } from "../src/clock.js";
import { readVideoSettings, videoFrameTime } from "../src/export-settings.js";
import { FADE_IN, HIDDEN, NIGHTCORE } from "../src/format.js";
import { nightcoreBeats } from "../src/nightcore.js";
import { replaySampleEvents } from "../src/replay-sounds.js";
import { ReplayRenderer } from "../src/renderer.js";
import { stretchMusic } from "../src/time-stretch.js";

test("mania visibility cover follows combo, break fades and scroll orientation after a seek", () => {
  const renderer = Object.create(ReplayRenderer.prototype);
  renderer.surface = { clearTextures() {} };
  renderer.colors = new Map();
  const model = {
    map: {
      first: 2000,
      last: 10000,
      timing: [],
      breaks: [{ start: 7200, end: 8000 }],
    },
    replay: { mods: HIDDEN },
    simulation: {
      notes: [],
      events: [
        { time: 3000, combo: 480 },
        { time: 4000, combo: 0 },
      ],
    },
    effects: { rate: 1 },
  };
  const stage = { start: 100, end: 300, hit: 400, upsideDown: true };
  const cover = (time) => {
    let drawn;
    renderer.drawCover = (...args) => (drawn = args);
    renderer.drawVisibility(time, stage);
    return drawn;
  };
  renderer.set(model, null);
  assert.deepEqual(cover(2000), [100, 200, 280, 20, true, 1, true]);
  assert.deepEqual(cover(3000), [100, 200, 130, 20, true, 1, true]);
  assert.deepEqual(cover(4800), [100, 200, 190, 20, true, 1, true]);
  assert.equal(cover(7700)[5], 0.5);
  model.replay.mods = FADE_IN;
  renderer.set(model, null);
  assert.deepEqual(cover(2000), [100, 200, 120, 20, false, 1, true]);
});

test("stable Nightcore follows meter and tempo without using beatmap skin sounds", () => {
  const map = {
    first: 0,
    last: 280,
    sliderTickRate: 2,
    timing: [
      { time: 0, beatLength: 100, meter: 4, uninherited: true },
      { time: 130, beatLength: -50, meter: 4, uninherited: false },
      { time: 200, beatLength: 80, meter: 3, uninherited: true, effects: 8 },
    ],
  };
  const beats = (start, end) =>
    [...nightcoreBeats(map, start, end)].map(({ time, name }) => [
      time,
      name.slice("nightcore-".length),
    ]);
  assert.deepEqual(beats(0, 330), [
    [0, "finish"],
    [0, "kick"],
    [50, "hat"],
    [100, "clap"],
    [150, "hat"],
    [200, "kick"],
    [240, "hat"],
    [280, "clap"],
    [320, "kick"],
  ]);
  map.sliderTickRate = 1;
  assert.deepEqual(beats(120, 330), [
    [200, "kick"],
    [280, "clap"],
    [320, "kick"],
  ]);
  assert.deepEqual(beats(1150, 1180), [
    [1160, "finish"],
    [1160, "kick"],
  ]);

  const customKick = () => {};
  const fallbackKick = () => {};
  const sounds = replaySampleEvents(
    {
      map,
      replay: { mods: NIGHTCORE, endTime: 310 },
      soundFiles: new Map([["nightcore-kick.wav", () => {}]]),
      simulation: {
        inputs: [],
        notes: [],
        hits: [],
        events: [],
        failureTime: 150,
      },
      hitWindows: [],
      effects: { bursts: [] },
    },
    {
      sounds: new Map([["nightcore-kick.ogg", customKick]]),
      fallback: { sounds: new Map([["nightcore-kick.wav", fallbackKick]]) },
    },
  );
  assert.deepEqual(sounds.events, [
    { time: 0, gain: 1, sources: [customKick, fallbackKick] },
  ]);
});

test("changing Nightcore speed keeps its pitch mode and replay position", () => {
  const audio = new EventTarget();
  audio.pause = audio.load = audio.removeAttribute = () => {};
  const clock = new ReplayClock(audio);
  clock.load("", -1000, 12000, 1.5, false);
  clock.seek(3360);
  clock.setRate(1);
  assert.equal(clock.time(), 3360);
  assert.equal(audio.playbackRate, 1);
  assert.equal(audio.preservesPitch, false);
  clock.load("", -1000, 12000, 0.75);
  assert.equal(audio.preservesPitch, true);
});

test("very low preview speed keeps the chart clock running until music can resume", () => {
  const audio = new EventTarget();
  audio.load = audio.removeAttribute = () => {};
  audio.pause = () => (audio.paused = true);
  audio.play = async () => (audio.paused = false);
  Object.defineProperty(audio, "playbackRate", {
    get: () => audio.rate,
    set(rate) {
      if (rate < 0.0625)
        throw new DOMException("Unsupported rate", "NotSupportedError");
      audio.rate = rate;
    },
  });
  const clock = new ReplayClock(audio);
  clock.load("music", 0, 12000, 1);
  clock.seek(3500);
  clock.play();
  clock.setRate(0.05);
  assert.equal(clock.mediaPlaying, false);
  assert.equal(audio.paused, true);
  clock.epoch -= 1000;
  assert(Math.abs(clock.time() - 3550) < 1);
  clock.setRate(3);
  assert(Math.abs(clock.time() - 3550) < 1);
  assert.equal(clock.mediaPlaying, true);
  assert.equal(audio.playbackRate, 3);
  assert.equal(audio.paused, false);
});

test("original-speed export uses the same beatmap times with a longer frame timeline", () => {
  const fields = {
    height: "480",
    fps: "30",
    preset: "fast",
    start: "2",
    end: "5",
    results: "0",
    bitrate: "",
    keyframe: "2",
    codec: "auto",
    fullFlashlightView: "on",
  };
  const range = { begin: 0, end: 5000, rate: 1.5 };
  const modded = readVideoSettings(fields, range);
  const original = readVideoSettings({ ...fields, originalSpeed: "on" }, range);
  assert.equal(original.fullFlashlightView, true);
  assert.equal(modded.gameplayFrames, 60);
  assert.equal(original.gameplayFrames, 90);
  assert.equal(videoFrameTime(modded, 20), videoFrameTime(original, 30));
});

test("DT and HT soundtrack stretching retains pitch across output chunks", () => {
  const source = Float32Array.from({ length: 48000 * 3 }, (_, i) =>
    Math.sin((i * 2 * Math.PI * 440) / 48000),
  );
  for (const rate of [0.75, 1.5]) {
    const render = stretchMusic([source, source], 24000, rate);
    const first = new Float32Array(18730);
    const second = new Float32Array(48000 - first.length);
    render([first, first], first.length);
    render([second, second], second.length);
    assert.ok(Math.abs(second[0] - first[first.length - 1]) < 0.08);
    const output = [...first, ...second];
    let crossings = 0;
    for (let i = 1; i < output.length; i++)
      if (output[i - 1] < 0 && output[i] >= 0) crossings++;
    assert.ok(Math.abs(crossings - 440) <= 2, `${rate}x: ${crossings} Hz`);
  }
});
