import "./style.css";
import "./stable.css";
import { ReplayClock } from "./clock.js";
import { createDiagnostics } from "./diagnostics.js";
import { setupVideoExport } from "./export-dialog.js";
import { ReplayRenderer, HIT_COLOR, HIT_LABEL, WIDTH } from "./renderer.js";
import { accuracy, displayMods, grade, SCORE_V2 } from "./format.js";
import { acquireBeatmap, loadReplay } from "./load.js";
import { readBeatmapArchive } from "./beatmap.js";
import { prepareBeatmapAudio } from "./audio.js";
import { simulate, trackRate } from "./judgement.js";
import { stableHitWindows } from "./stable-judgement.js";
import { prepareReplayEffects } from "./replay-effects.js";
import { drawHitErrorMeter } from "./hit-error-meter.js";
import { Skin } from "./skin.js";
import { loadSkinDisplay, skinBadge, skinNumber } from "./skin-display.js";

const byId = (key) => document.getElementById(key);
const app = byId("app");
const transport = byId("transport");
const drawer = byId("replay-drawer");
const skinProfile = byId("skin-profile");
const exportButton = byId("open-export");
const controls = {
  play: byId("play"),
  progress: byId("progress"),
  speed: byId("speed"),
  time: byId("time"),
  resultsButton: byId("show-results"),
  welcome: byId("welcome"),
  hud: byId("hud"),
  results: byId("results"),
  score: byId("live-score"),
  accuracy: byId("live-accuracy"),
  life: byId("life-fill"),
};
const audio = byId("audio");
let stage = byId("stage");
const display = byId("display");
const timeRing = byId("hud-time-ring");
const rankingCursor = byId("ranking-cursor");
const rankingCursorBody = byId("ranking-cursor-body");
const rankingCursorMiddle = byId("ranking-cursor-middle");
let renderer = new ReplayRenderer(stage);
const clock = new ReplayClock(audio, () =>
  setStatus("浏览器无法播放这份音频，画面会继续。", true),
);
const offsetCanvas = byId("offsets");
const offsets = offsetCanvas.getContext("2d");
let defaultSkin = new Skin();
let skin = defaultSkin;
let selectedCustomSkin = false;
let skinRevision = 0;
let local = false;
let model = null;
let current = null;
let uploaded = null;
let assetUrls = [];
let showingResults = false;
let skinDisplay = null;
let healthSprite = null;
let resultDetails = null;
let computedResults = false;
let hideTimer;
let nextControlsPaint = 0;
let nextOffsetPaint = 0;
let previousHealth;
let previousRing;

const diagnosticsButton = byId("toggle-diagnostics");
const diagnostics = createDiagnostics(
  byId("diagnostics"),
  diagnosticsButton,
  () => {
    const batches = renderer.surface.drawCalls;
    const surface = `${renderer.backend} · ${stage.width}×${stage.height}${batches === undefined ? "" : ` · ${batches} 批`}`;
    if (!model) return `${surface} · 等待回放`;
    const state = showingResults ? "成绩" : clock.playing ? "播放" : "暂停";
    const source = clock.mediaPlaying ? "音频时钟" : "画面时钟";
    const position = Number(controls.progress.value);
    return `${surface} · ${state} · ${(position / 1000).toFixed(3)} s\n${source} · ${clock.rate.toFixed(2)}× · ${skinProfile.value}`;
  },
);
const videoExport = setupVideoExport(diagnostics.log);

function setDrawer(open) {
  const active = app.classList.contains("theatre");
  app.classList.toggle("drawer-open", active && open);
  drawer.hidden = active && !open;
  byId("toggle-drawer").setAttribute("aria-expanded", String(active && open));
}

function revealControls() {
  clearTimeout(hideTimer);
  app.classList.remove("controls-idle");
  if (!clock.playing || app.classList.contains("drawer-open")) return;
  hideTimer = setTimeout(() => app.classList.add("controls-idle"), 1900);
}

function toggleClean() {
  const clean = app.classList.toggle("clean-frame");
  if (clean) {
    setDrawer(false);
    if (transport.contains(document.activeElement))
      document.activeElement.blur();
  }
  revealControls();
}

function setStatus(message, error = false) {
  byId("status").textContent = message;
  byId("status").dataset.error = String(error);
  diagnostics.log(error ? "error" : "info", message);
}

function resource(data, type) {
  if (!data) return "";
  const url = URL.createObjectURL(
    data instanceof Blob ? data : new Blob([data], { type }),
  );
  assetUrls.push(url);
  return url;
}

function titleFor(map) {
  const { Artist, Title, Version } = map.metadata;
  return `${Artist ? `${Artist} - ` : ""}${Title || "Untitled"}${Version ? ` [${Version}]` : ""}`;
}

function timeLabel(value) {
  const seconds = Math.floor(Math.abs(value) / 1000);
  return `${value < 0 ? "−" : ""}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function showResults(show) {
  const theatre = Boolean(model) || show;
  const changed =
    showingResults !== show || theatre !== app.classList.contains("theatre");
  showingResults = show;
  app.classList.toggle("theatre", theatre);
  app.classList.toggle("showing-results", show);
  if (changed) {
    app.classList.remove("clean-frame");
    setDrawer(false);
  }
  byId("toggle-drawer").hidden = !theatre;
  byId("hide-controls").hidden = !theatre;
  byId("close-drawer").hidden = !theatre;
  controls.results.hidden = !show;
  if (!show) hideRankingCursor();
  controls.hud.hidden = show || !model;
  byId("stable-social").hidden = !theatre;
  controls.resultsButton.textContent = show ? "返回画面" : "成绩";
  controls.play.textContent = clock.playing ? "暂停" : "播放";
  revealControls();
}

function drawHealthGraph(life) {
  const canvas = byId("result-graph");
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (life.length < 2) return;
  const start = life[0][0];
  const duration = Math.max(1, life[life.length - 1][0] - start);
  const stride = Math.ceil(life.length / 100);
  const position = ([time, health]) => [
    11 + (419 * (time - start)) / duration,
    11 + 190 * (1 - Math.max(0, Math.min(1, health))),
  ];
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (let index = stride; index < life.length; index += stride) {
    ctx.strokeStyle = life[index][1] < 0.5 ? "#e11e25" : "#a2d929";
    ctx.beginPath();
    ctx.moveTo(...position(life[index - stride]));
    ctx.lineTo(...position(life[index]));
    ctx.stroke();
  }
}

function populateResults(replay, map, background) {
  resultDetails = replay;
  computedResults = true;
  byId("result-art").style.backgroundImage = background
    ? `url("${background}")`
    : "";
  byId("result-title").textContent = titleFor(map);
  const date = Number.isFinite(replay.date.valueOf())
    ? `${new Intl.DateTimeFormat("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(replay.date)}`
    : "";
  byId("result-creator").textContent = map.metadata.Creator
    ? `Beatmap by ${map.metadata.Creator}`
    : "";
  byId("result-byline").textContent =
    `Played by ${replay.player}${date ? ` on ${date}.` : ""}`;
  byId("result-recomputed").disabled = !model;
  updateResultNumbers();
  drawHealthGraph(replay.life);
}

function updateResultNumbers() {
  if (!resultDetails) return;
  const replay = resultDetails;
  const simulation = model && computedResults ? model.simulation : null;
  const counts = simulation ? simulation.counts : replay.counts;
  const v2 = Boolean(replay.mods & SCORE_V2);
  const score = simulation ? simulation.at(Infinity).score : replay.score;
  const combo = simulation ? simulation.maxCombo : replay.combo;
  const ranking = grade({ counts, mods: replay.mods });
  const profile = skinProfile.value;
  skinBadge(
    byId("result-grade"),
    ranking,
    skinDisplay && skinDisplay.badges.get(ranking),
  );
  skinNumber(
    byId("result-score"),
    String(score).padStart(7, "0"),
    skinDisplay,
    { fixed: true, overlap: -1, profile },
  );
  skinNumber(
    byId("result-accuracy"),
    `${(accuracy(counts, v2) * 100).toFixed(2)}%`,
    skinDisplay,
    { profile },
  );
  skinNumber(byId("result-combo"), `${combo}×`, skinDisplay, { profile });
  byId("result-recorded").setAttribute("aria-pressed", String(!simulation));
  byId("result-recomputed").setAttribute(
    "aria-pressed",
    String(Boolean(simulation)),
  );
  controls.results.dataset.recomputed = String(Boolean(simulation));
  controls.results.setAttribute(
    "aria-label",
    simulation ? "回放结算 · 引擎重算" : "回放结算 · 回放记录",
  );
  const grid = byId("result-hits");
  grid.textContent = "";
  const results = [300, 320, 200, 100, 50, 0];
  for (const [index, result] of results.entries()) {
    const cell = document.createElement("div");
    const label = document.createElement("span");
    const count = document.createElement("strong");
    cell.style.setProperty("--result-column", `${(index % 2) * 450}px`);
    cell.style.setProperty(
      "--result-row",
      `${309 + Math.floor(index / 2) * 135}px`,
    );
    label.className = "hit-icon";
    count.className = "sprite-value";
    skinBadge(
      label,
      HIT_LABEL[result],
      skinDisplay && skinDisplay.results.get(result),
    );
    label.style.color = HIT_COLOR[result];
    skinNumber(count, `${counts[result] || 0}×`, skinDisplay, { profile });
    cell.append(label, count);
    grid.append(cell);
  }
}

function paint(frameTime) {
  if (!model || showingResults) return;
  const paintStart = diagnostics.enabled ? performance.now() : null;
  const time = Math.min(clock.end, clock.time());
  if (time >= clock.end && clock.playing) {
    clock.pause();
    clock.seek(clock.end);
    showResults(true);
  }
  const state = model.simulation.at(time);
  const live = model.effects.numbersAt(time);
  const profile = skinProfile.value;
  renderer.render(time, state);
  skinNumber(controls.score, String(live.score).padStart(8, "0"), skinDisplay, {
    fixed: true,
    overlap: 0,
    profile,
  });
  skinNumber(
    controls.accuracy,
    `${(live.accuracy * 100).toFixed(2)}%`,
    skinDisplay,
    { profile },
  );
  const health =
    Math.round(Math.max(0, Math.min(1, state.health)) * 2048) / 2048;
  if (skinDisplay.health.length) {
    const frame = Math.floor(
      (Math.max(0, time) * skinDisplay.healthFrameRate) / 1000,
    );
    paintHealth(skinDisplay.health[frame % skinDisplay.health.length]);
  }
  if (health !== previousHealth) {
    controls.life.style.setProperty("--health", health);
    controls.life.style.setProperty(
      "--health-hidden",
      `${(1 - health) * 100}%`,
    );
    previousHealth = health;
  }
  if (frameTime === undefined || frameTime >= nextControlsPaint) {
    const progress =
      Math.round(
        Math.max(
          0,
          Math.min(
            1,
            (time - model.map.first) /
              Math.max(1, model.map.last - model.map.first),
          ),
        ) * 720,
      ) / 720;
    if (progress !== previousRing) {
      timeRing.style.setProperty("--ring-progress", `${progress * 100}%`);
      previousRing = progress;
    }
    const label = `${timeLabel(time)} / ${timeLabel(clock.end)}`;
    if (controls.time.value !== label) controls.time.value = label;
    controls.progress.value = String(Math.round(time));
    if (frameTime !== undefined) nextControlsPaint = frameTime + 1000 / 30;
  }
  if (frameTime === undefined || frameTime >= nextOffsetPaint) {
    drawHitErrorMeter(
      offsets,
      model.hitWindows,
      model.simulation.hits,
      state.hitIndex,
      time,
      model.effects.rate,
    );
    if (frameTime !== undefined) nextOffsetPaint = frameTime + 1000 / 120 - 0.5;
  }
  if (paintStart !== null) diagnostics.frame(performance.now() - paintStart);
}

function animationLoop(now) {
  if (clock.playing) paint(now);
  if (diagnostics.enabled) diagnostics.refresh(now, clock.playing);
  requestAnimationFrame(animationLoop);
}

function resetPlayer() {
  model = null;
  skinDisplay = null;
  resultDetails = null;
  renderer.set(null, null);
  clock.load("", 0, 0, 1);
  assetUrls.forEach((url) => URL.revokeObjectURL(url));
  assetUrls = [];
  controls.welcome.hidden = false;
  controls.time.value = "0:00 / 0:00";
  controls.progress.value = "0";
  showResults(false);
  byId("session").hidden = true;
  [
    controls.play,
    controls.progress,
    controls.speed,
    controls.resultsButton,
    exportButton,
  ].forEach((control) => {
    control.disabled = true;
  });
}

function applySkin(assets, overlay) {
  skinDisplay = overlay;
  model.assets = assets;
  renderer.set(model, assets);
  controls.hud.style.setProperty(
    "--stage-end",
    `${(assets.stage.end / WIDTH) * 1920 + 2}px`,
  );
  controls.hud.dataset.upsideDown = String(assets.stage.upsideDown);
  for (const [id, file, label] of [
    ["ranking-title", "ranking-title", "Ranking"],
    ["ranking-panel", "ranking-panel", ""],
    ["ranking-combo-label", "ranking-maxcombo", "Combo"],
    ["ranking-accuracy-label", "ranking-accuracy", "Accuracy"],
    ["ranking-graph-bg", "ranking-graph", ""],
    ["watch-again", "pause-replay", "Watch Replay"],
    ["ranking-back-art", "menu-back", ""],
    ["life-background", "scorebar-bg", ""],
  ]) {
    const element = byId(id);
    element.classList.add("sprite-art");
    skinBadge(element, label, overlay.art.get(file));
    if (id === "life-background") {
      const background = overlay.art.get(file);
      element.style.width = background ? `${background.width}px` : "";
    }
  }
  paintHealth(overlay.health[0]);
  const { cursor } = overlay;
  rankingCursor.dataset.centered = String(Boolean(cursor && cursor.centered));
  for (const [element, sprite] of [
    [rankingCursorBody, cursor && cursor.body],
    [rankingCursorMiddle, cursor && cursor.middle],
  ]) {
    skinBadge(element, "", sprite);
    element.style.width = sprite ? `${sprite.width * 1.40625}px` : "";
  }
  for (const target of [byId("hud-mod"), byId("result-mod")]) {
    target.textContent = "";
    for (const [label, sprite] of overlay.modSprites) {
      const badge = document.createElement("span");
      skinBadge(badge, label, sprite);
      target.append(badge);
    }
  }
}

function paintHealth(sprite) {
  if (healthSprite === sprite) return;
  healthSprite = sprite;
  controls.life.classList.toggle("skinned-life", Boolean(sprite));
  controls.life.style.width = sprite ? `${sprite.width}px` : "";
  skinBadge(controls.life, "", sprite);
}

function hideRankingCursor() {
  rankingCursor.hidden = true;
  controls.results.classList.remove("cursor-active");
}

async function installModel(task, archive, source) {
  const { replay } = task;
  const { map } = archive;
  const playableAudio = await prepareBeatmapAudio(
    archive.audio,
    map.audio || "",
  );
  if (current !== task || task.signal.aborted) return;
  let assets;
  let overlay;
  let revision;
  do {
    revision = skinRevision;
    [assets, overlay] = await Promise.all([
      renderer.prepare(skin, map.keys),
      loadSkinDisplay(skin, replay.mods),
    ]);
    if (current !== task || task.signal.aborted) return;
  } while (revision !== skinRevision);
  if (model) resetPlayer();
  const simulation = simulate(map, replay);
  const rate = trackRate(replay.mods);
  const effects = prepareReplayEffects(simulation, rate, replay.seed);
  const hitWindows = stableHitWindows(map.od, replay.mods);
  diagnostics.log(
    "info",
    titleFor(map),
    `${map.keys}K · ${simulation.notes.length} 个音符 · ${replay.frames.length} 个输入帧 · ${playableAudio ? playableAudio.type : "无音频"}`,
  );
  model = {
    map,
    replay,
    simulation,
    effects,
    hitWindows,
    audio: playableAudio,
  };
  applySkin(assets, overlay);
  const song = resource(playableAudio);
  const background = resource(archive.background, "");
  if (background && typeof Image.prototype.decode === "function") {
    const image = new Image();
    image.src = background;
    await image.decode().catch(() => {});
    if (current !== task || task.signal.aborted) return;
    if (image.naturalWidth) model.background = image;
  }
  const begin = map.first - 2200;
  const end = Math.max(map.last + 1250, replay.endTime);
  clock.load(song, begin, end, rate * Number(controls.speed.value));
  controls.progress.min = String(begin);
  controls.progress.max = String(end);
  [
    controls.play,
    controls.progress,
    controls.speed,
    controls.resultsButton,
    exportButton,
  ].forEach((control) => {
    control.disabled = false;
  });
  controls.welcome.hidden = true;
  byId("session").hidden = false;
  byId("track-title").textContent = titleFor(map);
  byId("track-byline").textContent =
    `${replay.player} · ${map.keys}K · ${displayMods(replay.mods)}`;
  populateResults(replay, map, background);
  setStatus(`${source} · MD5 已匹配${song ? "" : " · 谱面包缺少音频"}`);
  showResults(false);
  paint();
}

function nextTask(replay) {
  if (current) current.controller.abort();
  const controller = new AbortController();
  current = { controller, signal: controller.signal, replay };
  return current;
}

async function findMap(task, setId) {
  try {
    if (uploaded) {
      try {
        const archive = readBeatmapArchive(
          new Uint8Array(await uploaded.arrayBuffer()),
          task.replay.hash,
        );
        await installModel(task, archive, "导入的谱面");
        return;
      } catch (error) {
        if (task.signal.aborted) return;
        if (!setId) setStatus(`${error.message} 正在尝试在线获取。`);
      }
    }
    const archive = await acquireBeatmap(
      task.replay.hash,
      task.signal,
      local,
      setId,
    );
    await installModel(task, archive, "谱面已载入");
  } catch (error) {
    if (current !== task) return;
    setStatus(error.message, true);
    populateResults(
      task.replay,
      {
        metadata: { Title: task.label || "谱面待导入" },
        first: 0,
        last: task.replay.endTime,
      },
      "",
    );
    controls.resultsButton.disabled = false;
  }
}

async function selectReplay(read, label) {
  const task = nextTask(null);
  task.label = label;
  resetPlayer();
  setStatus("正在读取回放及查找谱面…");
  try {
    task.replay = await loadReplay(await read());
    if (current !== task) return;
    await findMap(task);
  } catch (error) {
    if (current === task)
      setStatus(error.message || "回放文件无法读取。", true);
  }
}

async function importMap(file) {
  if (file.size > 256 * 1024 * 1024) throw new Error("谱面包超过 256 MiB。");
  uploaded = file;
  if (!current || !current.replay) {
    setStatus(`已选取 ${file.name}。请导入对应回放。`);
    return;
  }
  const { replay, label } = current;
  const task = nextTask(replay);
  task.label = label;
  try {
    const archive = readBeatmapArchive(
      new Uint8Array(await file.arrayBuffer()),
      replay.hash,
    );
    await installModel(task, archive, "导入的谱面");
  } catch (error) {
    if (current === task) setStatus(error.message, true);
  }
}

async function setSkin(next, custom) {
  const revision = ++skinRevision;
  skin = next;
  next.fallback = custom ? defaultSkin : null;
  diagnostics.log("info", "皮肤", skin.name);
  selectedCustomSkin = custom;
  byId("skin-name").textContent = skin.name;
  byId("reset-skin").hidden = !custom;
  const activeModel = model;
  if (activeModel) {
    const [assets, overlay] = await Promise.all([
      renderer.prepare(next, model.map.keys),
      loadSkinDisplay(next, activeModel.replay.mods),
    ]);
    if (revision !== skinRevision || model !== activeModel) return;
    applySkin(assets, overlay);
    updateResultNumbers();
    paint();
  }
}

async function routeFiles(files) {
  const byExtension = (extensions) =>
    [...files].find((file) => extensions.test(file.name));
  const replay = byExtension(/\.osr$/i);
  const archive = byExtension(/\.osz$/i);
  const customSkin = byExtension(/\.(osk|zip)$/i);
  if (!replay && !archive && !customSkin)
    return setStatus("请选择 .osr、.osz 或皮肤压缩包。", true);
  if (customSkin) {
    try {
      if (customSkin.size > 128 * 1024 * 1024)
        throw new Error("皮肤压缩包超过 128 MiB。");
      await setSkin(
        await Skin.fromArchive(await customSkin.arrayBuffer(), customSkin.name),
        true,
      );
    } catch (error) {
      setStatus(error.message, true);
    }
  }
  if (archive) {
    if (replay && archive.size <= 256 * 1024 * 1024) uploaded = archive;
    else await importMap(archive);
  }
  if (replay) await selectReplay(() => replay.arrayBuffer(), replay.name);
}

function togglePlay() {
  if (!model) return;
  if (clock.playing) clock.pause();
  else {
    showResults(false);
    clock.play();
  }
  controls.play.textContent = clock.playing ? "暂停" : "播放";
  diagnostics.log(
    "info",
    controls.play.textContent === "暂停" ? "播放回放" : "暂停回放",
  );
  revealControls();
  paint();
}

for (const input of ["replay-file", "map-file", "skin-file"]) {
  byId(input).addEventListener("change", (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length)
      void routeFiles(files).catch((error) => setStatus(error.message, true));
  });
}
const drop = byId("drop");
app.addEventListener("dragover", (event) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  drop.classList.add("active");
});
app.addEventListener("dragleave", (event) => {
  if (!app.contains(event.relatedTarget)) drop.classList.remove("active");
});
app.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("active");
  void routeFiles(event.dataTransfer.files).catch((error) =>
    setStatus(error.message, true),
  );
});

controls.play.addEventListener("click", togglePlay);
exportButton.addEventListener("click", () => {
  if (!model || !skinDisplay) return;
  clock.pause();
  controls.play.textContent = "播放";
  revealControls();
  paint();
  videoExport.open({
    model,
    skin: skinDisplay,
    profile: skinProfile.value,
    scrollSpeed: renderer.scrollSpeed,
    range: { begin: clock.begin, end: clock.end, rate: model.effects.rate },
    result: {
      title: byId("result-title").textContent,
      creator: byId("result-creator").textContent,
      byline: byId("result-byline").textContent,
      graph: byId("result-graph"),
    },
  });
});
controls.progress.addEventListener("input", () => {
  showResults(false);
  clock.seek(Number(controls.progress.value));
  paint();
});
controls.progress.addEventListener("change", () =>
  diagnostics.log("debug", "定位", `${controls.progress.value} ms`),
);
controls.speed.addEventListener("change", () => {
  clock.setRate(trackRate(model.replay.mods) * Number(controls.speed.value));
  diagnostics.log("debug", "播放倍速", clock.rate);
});
skinProfile.addEventListener("change", () => {
  diagnostics.log("info", "皮肤兼容", skinProfile.value);
  updateResultNumbers();
  paint();
});
audio.addEventListener("error", () => {
  if (audio.error)
    diagnostics.log("error", "音频", audio.error.message || audio.error.code);
});
function toggleDiagnostics() {
  if (!diagnostics.enabled && app.classList.contains("clean-frame"))
    toggleClean();
  diagnostics.setEnabled(!diagnostics.enabled);
}
diagnosticsButton.addEventListener("click", toggleDiagnostics);
controls.resultsButton.addEventListener("click", () => {
  clock.pause();
  showResults(!showingResults);
  paint();
});
controls.results.addEventListener("pointermove", (event) => {
  if (event.pointerType !== "mouse" || !skinDisplay || !skinDisplay.cursor)
    return;
  const rect = display.getBoundingClientRect();
  rankingCursor.style.left = `${((event.clientX - rect.left) * 1920) / rect.width}px`;
  rankingCursor.style.top = `${((event.clientY - rect.top) * 1080) / rect.height}px`;
  rankingCursor.hidden = false;
  controls.results.classList.add("cursor-active");
});
controls.results.addEventListener("pointerleave", hideRankingCursor);
byId("back-to-stage").addEventListener("click", () => {
  showResults(false);
  paint();
});
byId("result-recorded").addEventListener("click", () => {
  computedResults = false;
  updateResultNumbers();
});
byId("result-recomputed").addEventListener("click", () => {
  computedResults = true;
  updateResultNumbers();
});
byId("toggle-drawer").addEventListener("click", () => {
  const open = drawer.hidden;
  setDrawer(open);
  if (open) byId("close-drawer").focus();
  revealControls();
});
byId("close-drawer").addEventListener("click", () => {
  setDrawer(false);
  byId("toggle-drawer").focus();
  revealControls();
});
byId("hide-controls").addEventListener("click", toggleClean);
document
  .querySelector(".player")
  .addEventListener("pointermove", revealControls);
document.querySelector(".player").addEventListener("focusin", revealControls);
stage.addEventListener("click", () => {
  if (app.classList.contains("clean-frame")) toggleClean();
  else togglePlay();
});
byId("watch-again").addEventListener("click", () => {
  if (!model) {
    showResults(false);
    return;
  }
  clock.seek(clock.begin);
  togglePlay();
});
byId("scroll").addEventListener("input", (event) => {
  renderer.scrollSpeed = Number(event.target.value);
  paint();
});
byId("fullscreen").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await app.requestFullscreen();
  } catch {
    setStatus("此浏览器无法进入全屏。", true);
  }
});
document.addEventListener("fullscreenchange", () => {
  byId("fullscreen").textContent = document.fullscreenElement
    ? "退出全屏"
    : "全屏";
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && app.classList.contains("drawer-open")) {
    setDrawer(false);
    revealControls();
    return;
  }
  if (
    event.code === "KeyD" &&
    !event.repeat &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)
  ) {
    toggleDiagnostics();
    return;
  }
  if (
    model &&
    !showingResults &&
    event.code === "KeyH" &&
    !/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)
  ) {
    toggleClean();
    return;
  }
  if (model && showingResults && event.code === "KeyR" && !event.repeat) {
    computedResults = !computedResults;
    updateResultNumbers();
    return;
  }
  if (
    !model ||
    /^(INPUT|SELECT|BUTTON|TEXTAREA|SUMMARY)$/.test(event.target.tagName)
  )
    return;
  if (event.code === "Space") {
    event.preventDefault();
    togglePlay();
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    showResults(false);
    clock.seek(clock.time() + (event.key === "ArrowLeft" ? -5000 : 5000));
    paint();
  }
});
byId("set-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!current || !current.replay) {
    setStatus("请先导入回放。", true);
    return;
  }
  const id = Number(byId("set-id").value);
  if (!Number.isSafeInteger(id) || id <= 0) return;
  const task = nextTask(current.replay);
  setStatus("正在获取指定谱面集…");
  void findMap(task, id);
});
byId("reset-skin").addEventListener("click", () => {
  void setSkin(defaultSkin, false);
});

async function loadDefaultAssets() {
  try {
    const response = await fetch("./default-skin/manifest.json");
    if (!response.ok) throw new Error("缺少内置皮肤清单。");
    const manifest = await response.json();
    defaultSkin = await Skin.fromLocal(manifest.files, "./default-skin/");
    if (typeof FontFace === "function") {
      await Promise.all(
        [
          ["Aller_Std_Lt.ttf", 300],
          ["Aller_Std_Rg.ttf", 400],
          ["Aller_Std_Bd.ttf", 700],
        ].map(async ([file, weight]) => {
          const url = new URL(`./fonts/${file}`, document.baseURI).href;
          const face = new FontFace("Replay Aller", `url("${url}")`, {
            weight: String(weight),
          });
          try {
            document.fonts.add(await face.load());
          } catch {
            // Font loading can fail in restricted environments.
          }
        }),
      );
    }
    if (!selectedCustomSkin) await setSkin(defaultSkin, false);
  } catch (error) {
    setStatus(`内置皮肤无法载入：${error.message}`, true);
  }
}

async function localExamples() {
  if (!import.meta.env.DEV) return;
  try {
    const response = await fetch("./__local/manifest");
    if (!response.ok) return;
    const manifest = await response.json();
    local = true;
    manifest.samples.forEach((sample, index) => {
      if (!sample.replay) return;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.sample = String(index);
      const name = document.createElement("strong");
      const mods = document.createElement("small");
      name.textContent = sample.title;
      mods.textContent = `${sample.artist} · ${sample.mode}`;
      button.append(name, mods);
      button.addEventListener("click", () => {
        void selectReplay(async () => {
          const source = await fetch(`./__local/replay/${index}`);
          if (!source.ok) throw new Error("工作区样例无法读取。");
          return source.arrayBuffer();
        }, sample.title);
      });
      byId("samples").append(button);
      byId("sample-panel").hidden = false;
    });
  } catch (error) {
    setStatus(`工作区样例无法载入：${error.message}`, true);
  }
}

byId("engine").textContent = renderer.backend;
if (!import.meta.env.DEV)
  document.querySelector("#welcome p").textContent = "选择或拖入 .osr 回放。";
if (typeof ResizeObserver === "function") {
  const observer = new ResizeObserver(([entry]) => {
    display.style.setProperty("--stage-scale", entry.contentRect.width / 1920);
    const width = Math.round(
      Math.min(3840, entry.contentRect.width * window.devicePixelRatio),
    );
    const height = Math.round((width * 9) / 16);
    if (width <= 0 || stage.width === width) return;
    stage.width = width;
    stage.height = height;
    paint();
  });
  observer.observe(display);
}
void loadDefaultAssets();
void localExamples();
requestAnimationFrame(animationLoop);
