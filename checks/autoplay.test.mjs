import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { createAutoplayReplay } from "../src/autoplay.js";
import { checksum, openAutoplayBeatmaps } from "../src/beatmap.js";
import { simulate } from "../src/judgement.js";

const osu = (version, mode = 3) =>
  strToU8(`osu file format v14
[General]
AudioFilename: song.MP3
Mode: ${mode}
[Metadata]
Title: Test
Version: ${version}
[Difficulty]
CircleSize: 4
[Events]
0,0,"art.png",0,0
[HitObjects]
64,192,1000,1,0,0:0:0:0:
192,192,1000,128,0,1200:0:0:0:0:
64,192,1010,1,0,0:0:0:0:
192,192,1200,1,0,0:0:0:0:
64,192,1300,128,0,1300:0:0:0:0:
`);

test("Auto uses lazer's tap spacing, hold releases and simultaneous key changes", async () => {
  const bytes = osu("4K");
  const source = await openAutoplayBeatmaps({
    files: [new File([bytes], "4K.osu")],
  });
  const archive = await source.read(source.difficulties[0]);
  const replay = createAutoplayReplay(archive);
  assert.equal(replay.hash, checksum(bytes));
  assert.deepEqual(replay.frames, [
    { time: 1000, keys: 3 },
    { time: 1009, keys: 2 },
    { time: 1010, keys: 3 },
    { time: 1030, keys: 2 },
    { time: 1200, keys: 0 },
    { time: 1200, keys: 2 },
    { time: 1220, keys: 0 },
    { time: 1300, keys: 1 },
    { time: 1301, keys: 0 },
  ]);
  const simulation = simulate(archive.map, replay, "lazer");
  assert.deepEqual(simulation.counts, { 320: 6 });
  assert.equal(simulation.at(Infinity).accuracy, 1);
});

const packageEntries = {
  "A/One.osu": osu("One"),
  "B/Two.osu": osu("Two"),
  "C/Three.osu": osu("Missing media"),
  "A/Standard.osu": osu("Standard", 0),
  "A/song.mp3": strToU8("A song"),
  "A/art.png": strToU8("A art"),
  "B/song.mp3": strToU8("B song"),
  "B/art.png": strToU8("B art"),
  "B/normal-hitnormal.wav": strToU8("B hitsound"),
  "song.mp3": strToU8("Unrelated root song"),
  "art.png": strToU8("Unrelated root art"),
  "normal-hitnormal.wav": strToU8("Unrelated root hitsound"),
};

for (const [input, source] of [
  ["OSZ", { archive: new File([zipSync(packageEntries)], "maps.osz") }],
  [
    "folder",
    {
      files: Object.entries(packageEntries).map(([name, bytes]) =>
        Object.assign(new File([bytes], name.split("/").pop()), {
          webkitRelativePath: `Maps/${name}`,
        }),
      ),
    },
  ],
]) {
  test(`Auto ${input} lists only mania maps and loads media for the selected path`, async () => {
    const beatmaps = await openAutoplayBeatmaps(source);
    assert.deepEqual(
      beatmaps.difficulties.map(({ name }) => name),
      ["A/One.osu", "B/Two.osu", "C/Three.osu"],
    );
    const selected = await beatmaps.read(beatmaps.difficulties[1]);
    assert.equal(selected.map.metadata.Version, "Two");
    assert.equal(selected.hash, checksum(packageEntries["B/Two.osu"]));
    assert.equal(new TextDecoder().decode(selected.audio), "B song");
    assert.equal(new TextDecoder().decode(selected.background), "B art");
    assert.equal(
      await selected.sounds.get("normal-hitnormal.wav")().text(),
      "B hitsound",
    );
    const missing = await beatmaps.read(beatmaps.difficulties[2]);
    assert.equal(missing.audio, undefined);
    assert.equal(missing.background, undefined);
    assert.equal(missing.sounds.size, 0);
  });
}
