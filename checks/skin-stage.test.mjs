import assert from "node:assert/strict";
import { test } from "node:test";
import { HEIGHT, ReplayRenderer } from "../src/renderer.js";
import { Skin } from "../src/skin.js";
import { SkinAnimation } from "../src/skin-animation.js";
import { loadSkinDisplay } from "../src/skin-display.js";

test("scroll direction overrides the active stage without changing the skin", async () => {
  const skin = new Skin("[Mania]\nKeys: 4\nUpsideDown: 1\nHitPosition: 392");
  const stage = await skin.stage(4);
  const renderer = new ReplayRenderer(null, {
    surface: { clearTextures() {} },
  });
  renderer.set(null, { stage });
  assert.equal(renderer.stage, stage);
  assert.equal(renderer.stage.upsideDown, true);
  renderer.setScrollDirection("down");
  assert.equal(renderer.stage.upsideDown, false);
  assert.equal(stage.upsideDown, true);
  renderer.setScrollDirection("up");
  const fallback = await new Skin().stage(4);
  renderer.set(null, { stage: fallback });
  assert.equal(renderer.stage.upsideDown, true);

  const rectangles = [];
  renderer.rect = (...geometry) => rectangles.push(geometry);
  renderer.drawKeys(renderer.stage, 0);
  assert.equal(rectangles[0][1], 0);
  assert.equal(rectangles[1][1] + rectangles[1][3], HEIGHT - fallback.hit);

  renderer.setScrollDirection("skin");
  assert.equal(renderer.stage, fallback);
  assert.equal(renderer.stage.upsideDown, false);
});

test("stable caps individual lane widths before applying signed column gaps", async () => {
  const skin = new Skin(`[Mania]
Keys: 7
ColumnStart: 135
ColumnWidth: 150,120,110,100,110,120,100
ColumnSpacing: -20,-30,-10,0,-30,-10`);
  const stage = await skin.stage(7, 854);
  assert.deepEqual(
    stage.columns.map(({ left }) => left),
    [135, 215, 285, 375, 475, 545, 635],
  );
  assert.deepEqual(
    stage.columns.map(({ width }) => width),
    Array(7).fill(100),
  );
  assert.equal(stage.end, 735);
  assert.equal(stage.noteHeightScale, 100);
});

test("the right margin fits the lanes and their gaps at the same scale", async () => {
  const skin = new Skin(`[Mania]
Keys: 4
ColumnStart: 634
ColumnRight: 20
ColumnWidth: 90,90,90,90
ColumnSpacing: -10,0,-30`);
  const stage = await skin.stage(4, 854);
  assert.deepEqual(
    stage.columns.map(({ left }) => left),
    [634, 684, 740.25, 777.75],
  );
  assert.equal(stage.columns[0].width, 56.25);
  assert.equal(stage.end, 834);
});

test("stable uses the first receptor layer and stage image defined in each mania section", async () => {
  const skin = new Skin(`[Mania]
Keys: 4
KeysUnderNotes: 1
KeysUnderNotes: 0
StageLight: _blank
StageLight: mania/stage/stagelight
[Mania]
Keys: 7
KeysUnderNotes: 0
KeysUnderNotes: 1`);
  const blank = { image: {}, width: 1, height: 1 };
  skin.sprites.set("_blank", blank);
  const stage = await skin.stage(4);
  assert.equal(stage.keysUnderNotes, true);
  assert.deepEqual(stage.stageLight, [blank]);
  assert.equal((await skin.stage(7)).keysUnderNotes, false);
});

test("StageBottom discovers a full animation without decoding its frames", async () => {
  let reads = 0;
  const read = () => reads++;
  const skin = new Skin(
    "[Mania]\nKeys: 4\nStageBottom: art\\foreground",
    new Map(
      Array.from({ length: 480 }, (_, index) => [
        `art/foreground-${index}@2x`,
        read,
      ]),
    ),
  );
  assert.equal((await skin.stage(4)).bottom.length, 480);
  assert.equal(skin.stageBottom("none").length, 0);
  assert.equal(reads, 0);
});

test("mania lighting respects disabled, missing, and transparent skin overrides", async () => {
  const stageLight = { image: {}, width: 15, height: 25 };
  const tap = { image: {}, width: 12, height: 12 };
  const blank = { image: {}, width: 1, height: 1 };
  const bundled = new Skin();
  bundled.sprites.set("mania-stage-light", stageLight);
  bundled.sprites.set("lightingn", tap);
  const skin = new Skin(`[Mania]
Keys: 4
StageLight: mania/stage/stagelight
LightingN: null
LightingL: _blank
[Mania]
Keys: 7
StageLight: missing
LightingN: custom`);
  skin.fallback = bundled;
  skin.sprites.set("custom-0", tap);
  skin.sprites.set("_blank", blank);
  const stage = await skin.stage(4);
  assert.deepEqual(stage.stageLight, []);
  assert.deepEqual(stage.lightN, []);
  assert.deepEqual(stage.lightL, [blank]);
  skin.sprites.set("mania-stage-light", blank);
  assert.deepEqual((await skin.stage(4)).stageLight, [blank]);
  assert.deepEqual((await skin.stage(7)).lightN, [tap]);
  assert.deepEqual((await skin.stage(5)).lightN, [tap]);
  assert.deepEqual((await bundled.stage(4)).stageLight, [stageLight]);
});

test("StageBottom selects frames beyond 240 and releases retired decodes and textures", async () => {
  const released = [];
  const closed = [];
  const frames = Array.from({ length: 480 }, (_, id) => async () => ({
    image: { id, close: () => closed.push(id) },
  }));
  const animation = new SkinAnimation(frames, {
    releaseTexture: ({ id }) => released.push(id),
  });
  await animation.prepare(4500, true);
  assert.equal(animation.frame(4500).image.id, 270);
  const pending = animation.prepare(6500);
  assert.equal(animation.frame(6500).image.id, 270);
  await pending;
  assert.equal(animation.frame(6500).image.id, 390);
  for (let i = 0; i < 16; i++) {
    const time = 7001 + (i * 1000) / 60;
    await animation.prepare(time);
    animation.frame(time);
  }
  assert.ok(released.includes(270));
  const discarded = animation.prepare(2000);
  animation.dispose();
  assert.equal(await discarded, null);
  assert.equal(animation.frame(2000), null);
  assert.ok(released.includes(120));
  assert.deepEqual(released, closed);
});

test("ranking back discovers the full sequence and respects stable animation rates", async () => {
  const sprite = { image: {}, width: 255, height: 174 };
  const count = 260;
  let reads = 0;
  const files = new Map(
    Array.from({ length: count }, (_, index) => [
      `menu-back-${index}@2x`,
      () => reads++,
    ]),
  );
  for (const [setting, expected] of [
    ["", count],
    ["AnimationFramerate: -1", count],
    ["AnimationFramerate: 24", 24],
  ]) {
    const skin = new Skin(`[General]\n${setting}`, files);
    skin.fallback = new Skin();
    skin.sprites.set("menu-back-0", sprite);
    const display = await loadSkinDisplay(skin, 0);
    const { frames, frameRate } = display.backAnimation;
    assert.equal(frames.length, count);
    assert.equal(frameRate, expected);
    assert.equal(await frames[0](), sprite);
    const player = new SkinAnimation(frames, { frameRate });
    assert.equal(player.index((259.5 * 1000) / expected), 259);
    assert.equal(player.index((260.5 * 1000) / expected), 0);
  }
  const staticSkin = new Skin();
  staticSkin.fallback = new Skin();
  staticSkin.sprites.set("menu-back", sprite);
  const display = await loadSkinDisplay(staticSkin, 0);
  assert.equal(display.customBack, sprite);
  assert.equal(display.backAnimation, null);
  assert.equal(reads, 0);
});
