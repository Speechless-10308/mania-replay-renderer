import { errorText, LocalizedError, t } from "./i18n.js";
import "./style.css";
import "./stable.css";
import { onLanguageChange, setupLanguage } from "./locale-controls.js";
import { ReplayClock } from "./clock.js";
import {
  failureAudio,
  failureFallTime,
  resultsRevealTime,
  resultsTransitionOpacity,
  resultsTransitionTime,
} from "./results-transition.js";
import { createDiagnostics } from "./diagnostics.js";
import { setupVideoExport } from "./export-dialog.js";
import { setupPreviewControls } from "./preview-controls.js";
import { ReplayRenderer, HIT_COLOR, HIT_LABEL, WIDTH } from "./renderer.js";
import { FLASHLIGHT } from "./format.js";
import { acquireAutoplayMedia, acquireBeatmap, loadReplay } from "./load.js";
import {
  MAX_BEATMAP_PACKAGE,
  openAutoplayBeatmaps,
  readBeatmapArchive,
  readBeatmapFolder,
} from "./beatmap.js";
import { createAutoplayReplay } from "./autoplay.js";
import { prepareBeatmapAudio } from "./audio.js";
import { simulate, trackRate } from "./judgement.js";
import { stableHitWindows } from "./stable-judgement.js";
import { lazerHitWindows } from "./lazer-judgement.js";
import {
  adjustPitch,
  lazerBeatmap,
  rateMod,
  replayMods,
  unsupportedLazerMods,
} from "./lazer-mods.js";
import { formatAccuracy, replayScore } from "./replay-score.js";
import { loadLazerAvatar, readLazerAvatar } from "./lazer-hud-assets.js";
import { createLazerResults } from "./lazer-results.js";
import {
  lazerModContractedGap,
  lazerModGap,
  lazerModTop,
  lazerScreenUnit,
} from "./lazer-mod-flow.js";
import { prepareReplayEffects } from "./replay-effects.js";
import { prepareReplaySounds } from "./replay-sounds.js";
import { ReplaySoundPlayer } from "./sound-player.js";
import { drawHitErrorMeter, prepareHitErrorArrow } from "./hit-error-meter.js";
import { clampScrollSpeed, DEFAULT_SCROLL_SPEED } from "./scroll-speed.js";
import {
  rankingAccuracy,
  rankingCombo,
  rankingHitOrder,
  rankingHitPosition,
  rankingScore,
} from "./ranking-layout.js";
import { MAX_SKIN_PACKAGE, Skin, skinFolderAssets } from "./skin.js";
import { SkinAnimation } from "./skin-animation.js";
import { readSkinPreference, writeSkinPreference } from "./skin-storage.js";
import {
  loadRepositoryStars,
  loadVisitorCount,
  setupSiteDocs,
} from "./site-content.js";
import {
  loadSkinDisplay,
  rankBadge,
  skinBadge,
  skinNumber,
  skinRankingNumber,
} from "./skin-display.js";

setupLanguage();
const byId = (key) => document.getElementById(key);
const app = byId("app");
const siteDocs = byId("site-docs");
const importDialog = byId("import-dialog");
const autoDifficultyDialog = byId("auto-difficulty-dialog");
const exportDialog = byId("export-dialog");
const mapRecovery = byId("map-recovery");
const preview = setupPreviewControls(app, {
  overSkinProgress: (event) => skinProgressAt(event, true),
});
const rememberSkin = byId("remember-skin");
const skinProfile = byId("skin-profile");
const skinProfileOption = byId("skin-profile-option");
const scoringMode = byId("scoring-mode");
const scoringCompatibility = byId("scoring-compatibility");
let scoringRevision = 0;
const modeFor = (replay) =>
  scoringMode.value === "auto" ? replay.client || "stable" : scoringMode.value;
const digitProfile = (candidate = skin) =>
  candidate.format === "lazer" ||
  (selectedCustomSkin && skinProfile.value === "lazer")
    ? "lazer"
    : "stable";
const scrollDirection = byId("scroll-direction");
const exportButton = byId("open-export");
const avatarButton = byId("lazer-avatar");
const avatarInput = byId("lazer-avatar-file");
const controls = {
  play: byId("play"),
  progress: byId("progress"),
  speed: byId("speed"),
  speedValue: byId("speed-value"),
  scroll: byId("scroll"),
  scrollValue: byId("scroll-value"),
  fullFlashlightView: byId("full-flashlight-view"),
  originalSpeed: byId("original-speed"),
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
const rankingBack = byId("back-to-stage");
const rankingBackArt = byId("ranking-back-art");
let renderer = new ReplayRenderer(stage);
const scrollDirectionKey = "mania-replay-scroll-direction";
const scrollSpeedKey = "mania-replay-scroll-speed";
try {
  const savedDirection = localStorage.getItem(scrollDirectionKey);
  if (["up", "down"].includes(savedDirection))
    scrollDirection.value = savedDirection;
  const savedSpeed = localStorage.getItem(scrollSpeedKey);
  if (savedSpeed?.trim() && Number.isFinite(Number(savedSpeed)))
    renderer.scrollSpeed = clampScrollSpeed(Number(savedSpeed));
} catch {
  // The controls still work if the browser blocks local storage.
}
renderer.setScrollDirection(scrollDirection.value);
const clock = new ReplayClock(audio, () =>
  setStatus("浏览器无法播放这份音频，画面会继续。", true),
);
const offsetCanvas = byId("offsets");
const offsets = offsetCanvas.getContext("2d");
let defaultSkin = new Skin();
let skin = defaultSkin;
let selectedCustomSkin = false;
let skinRevision = 0;
let skinSelection = 0;
let skinSource = null;
let skinSaved = false;
let skinSaveFailed = false;
let pendingSkinWrite = Promise.resolve();
let local = false;
let model = null;
let current = null;
let assetUrls = [];
let showingResults = false;
const transitionLayer = byId("results-transition");
let transitionStart = null;
let failureAudioActive = false;
let musicVolume = 1;
let skinDisplay = null;
let backAnimation = null;
let backAnimationStart = null;
let backFrameTime = 0;
let backSprite;
let healthSprite = null;
let resultDetails = null;
let resultMap = null;
let lazerResultScore = null;
let lazerResultStart = null;
let paintLazerResult = null;
const lazerResult = byId("lazer-result");
const gameplayModDisplay = byId("hud-mod");
const gameplayScoreboard = controls.hud.querySelector(".hud-scoreboard");
let lastModBounds;
let computedResults = false;
let statusMessage = "";
let previewNoticeTimer;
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
    const resolution = `${renderer.backend} · ${stage.width}×${stage.height}`;
    const surface =
      batches === undefined
        ? resolution
        : `${resolution} · ${t("{count} 批", { count: batches })}`;
    if (!model) return `${surface} · ${t("等待回放")}`;
    const state = t(showingResults ? "成绩" : clock.playing ? "播放" : "暂停");
    const source = t(clock.mediaPlaying ? "音频时钟" : "画面时钟");
    const position = Number(controls.progress.value);
    return `${surface} · ${state} · ${(position / 1000).toFixed(3)} s\n${source} · ${clock.rate.toFixed(2)}× · ${skinProfile.value}`;
  },
);
const videoExport = setupVideoExport(diagnostics.log);
const soundPlayer = new ReplaySoundPlayer(diagnostics.log);
bindNumberPair(byId("music-volume"), byId("music-volume-value"), (value) => {
  musicVolume = value / 100;
  if (!failureAudioActive) audio.volume = musicVolume;
});
bindNumberPair(byId("sound-volume"), byId("sound-volume-value"), (value) =>
  soundPlayer.setVolume(value / 100),
);
const setPlaybackSpeed = bindNumberPair(
  controls.speed,
  controls.speedValue,
  updatePreviewRate,
);

function bindNumberPair(slider, field, apply) {
  const min = Number(slider.min);
  const max = Number(slider.max);
  const step = Number(slider.step);
  const set = (value, commit = true) => {
    const bounded = Number.isFinite(value)
      ? Math.min(max, Math.max(min, value))
      : slider.valueAsNumber;
    const rounded = Number((Math.round(bounded / step) * step).toFixed(2));
    slider.value = String(rounded);
    updateSliderFill(slider);
    if (commit) field.value = slider.value;
    apply(rounded);
  };
  slider.addEventListener("input", () => set(slider.valueAsNumber));
  field.addEventListener("input", () => {
    if (field.validity.valid && field.value !== "")
      set(field.valueAsNumber, false);
  });
  field.addEventListener("change", () => set(field.valueAsNumber));
  set(slider.valueAsNumber);
  return set;
}

function updateSliderFill(slider) {
  const min = Number(slider.min);
  const fraction = (slider.valueAsNumber - min) / (Number(slider.max) - min);
  slider.style.setProperty("--setting-fill", `${(fraction * 100).toFixed(2)}%`);
}

function toggleClean() {
  app.classList.toggle("clean-frame");
  preview.reset();
}

function renderStatus() {
  const message =
    typeof statusMessage === "function"
      ? statusMessage()
      : statusMessage instanceof Error
        ? errorText(statusMessage)
        : t(statusMessage);
  byId("status").textContent = message;
  const notice = byId("preview-notice");
  if (!notice.hidden) notice.textContent = message;
  return message;
}

function setStatus(message, error = false, previewMessage = false) {
  statusMessage = message;
  byId("status").dataset.error = String(error);
  const notice = byId("preview-notice");
  clearTimeout(previewNoticeTimer);
  notice.hidden = !model || !(error || previewMessage);
  if (!notice.hidden) {
    notice.dataset.error = String(error);
    previewNoticeTimer = setTimeout(() => (notice.hidden = true), 6500);
  }
  diagnostics.log(error ? "error" : "info", renderStatus());
}

function resource(data) {
  if (!data) return "";
  const url = URL.createObjectURL(data);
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

function showResults(show, duringTransition = false) {
  if (!duringTransition) {
    if (!show && (showingResults || transitionStart !== null)) clock.pause();
    transitionStart = null;
    transitionLayer.hidden = true;
    stopFailureAudio();
  }
  const theatre = Boolean(model) || show;
  const changed =
    showingResults !== show || theatre !== app.classList.contains("theatre");
  if (showingResults !== show) {
    soundPlayer.stop();
    if (show && model?.simulation.failureTime == null) soundPlayer.playResult();
    backAnimationStart = null;
    if (!show) backAnimation?.dispose();
    else if (backAnimation) paintRankingBack(skinDisplay.customBack);
  }
  showingResults = show;
  app.classList.toggle("theatre", theatre);
  app.classList.toggle("showing-results", show);
  if (changed) {
    app.classList.remove("clean-frame");
  }
  preview.setState(
    theatre,
    Boolean(model) && !show && transitionStart === null,
  );
  controls.welcome.hidden = theatre;
  controls.results.hidden = !show;
  if (show) {
    if (changed) refreshLazerResult();
  } else {
    paintLazerResult = null;
    lazerResultStart = null;
  }
  if (!show) hideRankingCursor();
  controls.hud.hidden = show || !model;
  byId("stable-social").hidden =
    !show || controls.results.dataset.lazerResult === "true";
  updateResultsButton();
  updatePlayButton();
}

function updateResultsButton() {
  controls.resultsButton.textContent = t(showingResults ? "返回画面" : "成绩");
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
  resultMap = map;
  computedResults = Boolean(
    model &&
    (replay.autoplay ||
      (replay.client !== "lazer" && model.simulation.failureTime === null) ||
      (replay.client === "lazer" && model.scoringMode === "stable")),
  );
  byId("result-art").style.backgroundImage = background
    ? `url("${background}")`
    : "";
  updateResultText();
  byId("result-recomputed").disabled = !model;
  updateResultNumbers();
  drawHealthGraph(replay.life);
}

function updateResultText() {
  if (!resultDetails) return;
  const replay = resultDetails;
  const map = resultMap;
  byId("result-title").textContent =
    model || map.metadata.Title ? titleFor(map) : "Beatmap not loaded";
  const date = Number.isFinite(replay.date?.valueOf())
    ? new Intl.DateTimeFormat("en-GB", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(replay.date)
    : "";
  byId("result-creator").textContent = map.metadata.Creator
    ? `Beatmap by ${map.metadata.Creator}`
    : "";
  byId("result-byline").textContent =
    `Played by ${replay.player}${date ? ` on ${date}` : ""}`;
}

function updateResultLabel() {
  if (!resultDetails) return;
  controls.results.setAttribute(
    "aria-label",
    model && computedResults
      ? "Replay results · Recalculated"
      : "Replay results · Recorded",
  );
}

function refreshLazerResult(restart = true) {
  const native = model?.scoringMode === "lazer" && lazerResultScore !== null;
  controls.results.dataset.lazerResult = String(native);
  lazerResult.hidden = !native;
  byId("stable-social").hidden = !showingResults || native;
  if (!native || !showingResults) {
    paintLazerResult = null;
    return;
  }
  if (restart || lazerResultStart === null)
    lazerResultStart = performance.now();
  const { score, rank, accuracy, combo } = lazerResultScore;
  lazerResult.setAttribute(
    "aria-label",
    `${resultDetails.player}. Grade ${rank}. Score ${score.toLocaleString("en-US")}. Accuracy ${formatAccuracy(accuracy, "lazer")}. Max combo ${combo}.`,
  );
  paintLazerResult = createLazerResults(
    lazerResult,
    model,
    lazerResultScore,
    skinDisplay,
  );
  paintLazerResult(performance.now() - lazerResultStart);
}

function updateResultNumbers() {
  if (!resultDetails) return;
  const replay = resultDetails;
  const mode = model?.scoringMode || replay.client || "stable";
  const simulation = model && computedResults ? model.simulation : null;
  const result = replayScore(replay, mode, simulation);
  const { counts, score, combo, rank: ranking, accuracy } = result;
  lazerResultScore = mode === "lazer" ? result : null;
  refreshLazerResult(false);
  const profile = digitProfile();
  skinBadge(
    byId("result-grade"),
    ranking,
    skinDisplay && rankBadge(skinDisplay, ranking, replay.mods),
  );
  skinRankingNumber(
    byId("result-score"),
    String(score).padStart(7, "0"),
    skinDisplay,
    rankingScore,
    profile,
  );
  skinRankingNumber(
    byId("result-accuracy"),
    formatAccuracy(accuracy, mode),
    skinDisplay,
    rankingAccuracy,
    profile,
  );
  skinRankingNumber(
    byId("result-combo"),
    `${combo}×`,
    skinDisplay,
    rankingCombo,
    profile,
  );
  byId("result-recorded").setAttribute("aria-pressed", String(!simulation));
  byId("result-recorded").disabled = Boolean(
    replay.autoplay ||
    (model && mode === "stable" && replay.client === "lazer"),
  );
  byId("result-recomputed").setAttribute(
    "aria-pressed",
    String(Boolean(simulation)),
  );
  controls.results.dataset.recomputed = String(Boolean(simulation));
  updateResultLabel();
  const grid = byId("result-hits");
  grid.textContent = "";
  for (const [index, result] of rankingHitOrder.entries()) {
    const cell = document.createElement("div");
    const label = document.createElement("span");
    const count = document.createElement("strong");
    const { left, top, number } = rankingHitPosition(index);
    cell.style.left = `${left}px`;
    cell.style.top = `${top}px`;
    label.className = "hit-icon";
    count.className = "sprite-value";
    skinBadge(
      label,
      HIT_LABEL[result],
      skinDisplay && skinDisplay.results.get(result),
    );
    label.style.color = HIT_COLOR[result];
    skinRankingNumber(
      count,
      `${counts[result] || 0}×`,
      skinDisplay,
      number,
      profile,
    );
    cell.append(label, count);
    grid.append(cell);
  }
}

function paint(
  frameTime,
  time = Math.min(clock.end, clock.time()),
  fall = null,
) {
  if (!model || showingResults) return;
  const paintStart = diagnostics.enabled ? performance.now() : null;
  soundPlayer.update(clock, time);
  const state = model.simulation.at(time);
  const live = model.effects.numbersAt(time);
  const profile = digitProfile();
  const bottomAnimation = renderer.bottomAnimation;
  const pending = bottomAnimation?.prepare(time, clock.playing);
  renderer.render(
    time,
    state,
    renderer.lazerHud
      ? (time, state) =>
          renderer.lazerHud(
            renderer,
            time,
            state,
            frameTime ?? performance.now(),
          )
      : null,
    fall,
  );
  if (pending && !clock.playing && fall === null)
    void pending.then((sprite) => {
      if (
        sprite &&
        renderer.bottomAnimation === bottomAnimation &&
        !showingResults &&
        !clock.playing &&
        transitionStart === null &&
        Math.min(clock.end, clock.time()) === time
      )
        renderer.render(
          time,
          state,
          renderer.lazerHud
            ? () => renderer.lazerHud(renderer, time, state, performance.now())
            : null,
        );
    });
  skinNumber(controls.score, String(live.score).padStart(8, "0"), skinDisplay, {
    fixed: true,
    overlap: profile === "lazer" ? 0 : undefined,
    profile,
  });
  skinNumber(
    controls.accuracy,
    formatAccuracy(live.accuracy, model.scoringMode),
    skinDisplay,
    { profile },
  );
  if (skinDisplay.lazerMods && !gameplayModDisplay.hidden) {
    const bottom = renderer.lazerHud
      ? renderer.lazerHud.topRightBottom
      : gameplayScoreboard.offsetHeight / lazerScreenUnit;
    const gap = lazerModGap(time, model.map.first, model.effects.rate);
    const top = lazerModTop(bottom);
    const bounds = `${top}/${gap}`;
    if (bounds !== lastModBounds) {
      gameplayModDisplay.style.setProperty("--lazer-mod-top", `${top}px`);
      gameplayModDisplay.style.setProperty(
        "--lazer-mod-gap",
        `${gap * lazerScreenUnit}px`,
      );
      gameplayModDisplay.dataset.settled = "false";
      lastModBounds = bounds;
      if (gap === lazerModContractedGap)
        requestAnimationFrame(() => {
          if (lastModBounds === bounds)
            gameplayModDisplay.dataset.settled = "true";
        });
    }
  }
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
    const played = Math.max(
      0,
      Math.min(1, (time - clock.begin) / Math.max(1, clock.end - clock.begin)),
    );
    controls.progress.style.setProperty("--played", `${played * 100}%`);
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
      model.hitErrorArrowAt(time),
    );
    if (frameTime !== undefined) nextOffsetPaint = frameTime + 1000 / 120 - 0.5;
  }
  if (paintStart !== null) diagnostics.frame(performance.now() - paintStart);
}

function stopFailureAudio() {
  if (!failureAudioActive) return;
  failureAudioActive = false;
  audio.pause();
  clock.setRate(clock.rate);
  audio.volume = musicVolume;
}

function updatePlayButton() {
  const label = t(clock.playing ? "暂停" : "播放");
  controls.play.dataset.playing = String(clock.playing);
  controls.play.setAttribute("aria-label", label);
  controls.play.title = label;
}

function paintRankingBack(sprite) {
  if (sprite === backSprite) return;
  backSprite = sprite;
  skinBadge(rankingBackArt, "", sprite);
}

function animationLoop(now) {
  if (transitionStart !== null) {
    let elapsed = now - transitionStart;
    if (model.simulation.failureTime !== null) {
      if (elapsed < failureFallTime) {
        if (failureAudioActive) {
          const music = failureAudio(elapsed, clock.rate);
          audio.preservesPitch = false;
          audio.playbackRate = music.rate;
          audio.volume = musicVolume * music.gain;
        }
        paint(now, clock.end, elapsed);
      } else {
        stopFailureAudio();
        if (elapsed - failureFallTime < resultsRevealTime)
          paint(now, clock.end, failureFallTime);
      }
      elapsed -= failureFallTime;
    }
    if (elapsed >= resultsRevealTime && !showingResults)
      showResults(true, true);
    transitionLayer.style.opacity = resultsTransitionOpacity(elapsed);
    if (elapsed >= resultsTransitionTime) {
      transitionStart = null;
      transitionLayer.hidden = true;
    }
  } else if (clock.playing) {
    const time = clock.time();
    if (time >= clock.end) {
      clock.finish();
      updatePlayButton();
      if (model.simulation.failureTime !== null) {
        failureAudioActive = !audio.paused;
        soundPlayer.stop();
      }
      paint();
      preview.setState(true, false);
      transitionStart = now;
      transitionLayer.style.opacity = 0;
      transitionLayer.hidden = false;
    } else paint(now, time);
  } else if (renderer.lazerHud?.progressAnimating(now)) paint(now);
  if (showingResults && paintLazerResult)
    paintLazerResult(now - lazerResultStart);
  if (showingResults && backAnimation && !paintLazerResult) {
    if (backAnimationStart === null) {
      backAnimationStart = now;
      backFrameTime = 0;
    }
    // Give decoding a refresh interval even when the display skips skin frames.
    const sprite = backAnimation.frame(backFrameTime);
    if (sprite) paintRankingBack(sprite);
    backFrameTime = now - backAnimationStart;
    backAnimation.prepare(backFrameTime, true);
  }
  if (diagnostics.enabled) diagnostics.refresh(now, clock.playing);
  requestAnimationFrame(animationLoop);
}

function resetPlayer() {
  videoExport.reset();
  soundPlayer.set(null);
  model = null;
  skinDisplay = null;
  avatarButton.hidden = true;
  resultDetails = null;
  resultMap = null;
  lazerResultScore = null;
  renderer.set(null, null);
  clock.load("", 0, 0, 1);
  assetUrls.forEach((url) => URL.revokeObjectURL(url));
  assetUrls = [];
  controls.welcome.hidden = false;
  controls.time.value = "0:00 / 0:00";
  controls.progress.value = "0";
  controls.progress.style.removeProperty("--played");
  showResults(false);
  backAnimation?.dispose();
  backAnimation = null;
  byId("session").hidden = true;
  mapRecovery.hidden = true;
  byId("preview-audio-status").textContent = "";
  [
    controls.play,
    controls.progress,
    controls.speed,
    controls.speedValue,
    controls.resultsButton,
    exportButton,
  ].forEach((control) => {
    control.disabled = true;
  });
}

function applySkin(assets, overlay, sounds) {
  skinDisplay = overlay;
  stage.style.touchAction = overlay.lazerHud?.some(
    ({ kind, legacy }) => kind === "progress" && !legacy,
  )
    ? "none"
    : "";
  avatarButton.hidden =
    model.scoringMode !== "lazer" &&
    !overlay.lazerHud?.some(({ kind }) => kind === "avatar");
  const replay = model.replay;
  if (!avatarButton.hidden) {
    overlay.avatar = replay.localAvatar || replay.onlineAvatar;
    if (!overlay.avatar && !replay.avatarRequest) {
      replay.avatarRequest = loadLazerAvatar(replay.lazer?.user_id).then(
        (image) => {
          replay.onlineAvatar = image;
          if (
            image &&
            model?.replay === replay &&
            skinDisplay &&
            !replay.localAvatar
          ) {
            skinDisplay.avatar = image;
            refreshLazerResult(false);
            paint();
          }
        },
      );
    }
  }
  model.assets = assets;
  model.sounds = sounds;
  soundPlayer.set(sounds);
  renderer.set(model, assets, overlay);
  controls.hud.dataset.lazerLayout = String(Boolean(renderer.lazerHud));
  controls.hud.dataset.lazerMods = String(overlay.lazerMods);
  controls.results.dataset.lazerMods = String(overlay.lazerMods);
  controls.hud.style.setProperty(
    "--stage-end",
    `${(assets.stage.end / WIDTH) * 1920 + 2}px`,
  );
  controls.hud.dataset.upsideDown = String(renderer.stage.upsideDown);
  for (const [id, file, label] of [
    ["ranking-title", "ranking-title", "Ranking"],
    ["ranking-panel", "ranking-panel", ""],
    ["ranking-combo-label", "ranking-maxcombo", "Combo"],
    ["ranking-accuracy-label", "ranking-accuracy", "Accuracy"],
    ["ranking-graph-bg", "ranking-graph", ""],
    ["watch-again", "pause-replay", "Watch Replay"],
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
  const { customBack, backAnimation: animation } = overlay;
  backAnimation?.dispose();
  backAnimation = animation
    ? new SkinAnimation(animation.frames, { frameRate: animation.frameRate })
    : null;
  backAnimationStart = null;
  rankingBack.classList.toggle("skinned-back", Boolean(customBack));
  rankingBack.style.setProperty("--back-width", customBack?.width || 0);
  rankingBack.style.setProperty("--back-height", customBack?.height || 0);
  paintRankingBack(customBack || overlay.art.get("menu-back"));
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
  const hud = gameplayModDisplay;
  hud.hidden = Boolean(overlay.lazerHud?.some(({ kind }) => kind === "mods"));
  for (const target of [hud, byId("result-mod")]) {
    target.textContent = "";
    for (const [index, [label, sprite]] of overlay.modSprites.entries()) {
      const option =
        target === hud &&
        (label === "FL"
          ? "fullFlashlightView"
          : ["DT", "NC", "HT", "DC"].includes(label)
            ? "originalSpeed"
            : null);
      const badge = document.createElement(option ? "button" : "span");
      skinBadge(badge, label, sprite);
      if (overlay.lazerMods && sprite) {
        badge.style.width = `${(67.5 * sprite.width) / sprite.height}px`;
        badge.style.zIndex = overlay.modSprites.length - index;
      }
      if (option) {
        badge.type = "button";
        badge.dataset.modOption = option;
        badge.dataset.mod = label;
        badge.addEventListener("click", () => controls[option].click());
      }
      target.append(badge);
    }
  }
  syncModControls();
}

function syncModControls() {
  byId("flashlight-option").hidden = !(model.replay.mods & FLASHLIGHT);
  byId("original-speed-option").hidden = model.effects.rate === 1;
  for (const button of byId("hud-mod").querySelectorAll("[data-mod-option]")) {
    const title =
      button.dataset.modOption === "fullFlashlightView"
        ? t("切换 FL 视野")
        : t("切换 {mod} 变速", { mod: button.dataset.mod });
    button.title = title;
    button.setAttribute("aria-label", title);
    button.setAttribute(
      "aria-pressed",
      String(!controls[button.dataset.modOption].checked),
    );
  }
}

function previewRate() {
  const rate = controls.originalSpeed.checked ? 1 : model.effects.rate;
  return rate * Number(controls.speed.value);
}

function updatePreviewAudioStatus() {
  byId("preview-audio-status").textContent =
    clock.url && !clock.mediaRateAccepted
      ? t("此倍速下音乐暂停，回放画面继续播放。")
      : "";
}

function updatePreviewRate() {
  if (!model) return;
  stopFailureAudio();
  clock.setRate(previewRate());
  updatePreviewAudioStatus();
  diagnostics.log("debug", t("播放倍速"), clock.rate);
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
  const playableAudio =
    model?.archive === archive
      ? model.audio
      : await prepareBeatmapAudio(archive.audio, archive.map.audio || "");
  await rememberedSkin;
  if (current !== task || task.signal.aborted) return;

  const background = archive.background
    ? URL.createObjectURL(new Blob([archive.background]))
    : "";
  try {
    await mountModel(task, archive, source, playableAudio, background);
  } finally {
    if (background && !assetUrls.includes(background))
      URL.revokeObjectURL(background);
  }
}

async function mountModel(task, archive, source, playableAudio, background) {
  const { replay } = task;
  const nextModel = {
    replay,
    archive,
    originalMap: archive.map,
    audio: playableAudio,
    soundFiles: archive.sounds,
  };
  if (background && typeof Image.prototype.decode === "function") {
    const image = new Image();
    image.src = background;
    await image.decode().catch(() => {});
    if (current !== task || task.signal.aborted) return;
    if (image.naturalWidth) nextModel.background = image;
  }
  let assets;
  let overlay;
  let sounds;
  let revision;
  let mode;
  do {
    revision = skinRevision;
    mode = modeFor(replay);
    Object.assign(nextModel, evaluateReplay(nextModel, mode));
    [assets, overlay, sounds] = await Promise.all([
      renderer.prepare(skin, nextModel.map.keys, digitProfile()),
      loadSkinDisplay(skin, replay.mods, nextModel.mods, digitProfile(), mode),
      prepareReplaySounds(nextModel, skin, diagnostics.log),
    ]);
    if (current !== task || task.signal.aborted) return;
  } while (revision !== skinRevision || mode !== modeFor(replay));
  const { map, simulation } = nextModel;
  if (model) resetPlayer();
  diagnostics.log(
    "info",
    titleFor(map),
    [
      `${map.keys}K`,
      t("{notes} 个音符", { notes: simulation.notes.length }),
      t("{frames} 个输入帧", { frames: replay.frames.length }),
      playableAudio ? playableAudio.type : t("无音乐"),
      t("{count} 个音效事件", { count: sounds.events.length }),
    ].join(" · "),
  );
  model = nextModel;
  if (background) assetUrls.push(background);
  updateScoringCompatibility();
  renderer.fullFlashlightView = controls.fullFlashlightView.checked = false;
  controls.originalSpeed.checked = false;
  applySkin(assets, overlay, sounds);
  syncScrollControls();
  const song = resource(playableAudio);
  const begin = map.first - 2200;
  const end =
    simulation.failureTime ?? Math.max(map.last + 1250, replay.endTime);
  if (simulation.failureTime !== null)
    diagnostics.log(
      "info",
      t("回放失败"),
      `${end} ms · ${t("输入结束于 {time} ms", { time: replay.endTime })}`,
    );
  clock.load(song, begin, end, previewRate(), !model.adjustPitch);
  updatePreviewAudioStatus();
  controls.progress.min = String(begin);
  controls.progress.max = String(end);
  [
    controls.play,
    controls.progress,
    controls.speed,
    controls.speedValue,
    controls.resultsButton,
    exportButton,
  ].forEach((control) => {
    control.disabled = false;
  });
  byId("session").hidden = false;
  mapRecovery.hidden = true;
  byId("track-title").textContent = titleFor(map);
  byId("track-title").title = byId("track-title").textContent;
  updateReplayPicker();
  populateResults(replay, map, background);
  const missingAutoMedia =
    replay.autoplay &&
    ((map.audio && !song) || (map.background && !nextModel.background));
  if (missingAutoMedia) {
    setStatus("谱面缺少部分音乐或背景素材，自动演奏仍可预览。", false, true);
  } else {
    setStatus(() =>
      [
        t(source),
        ...(!replay.autoplay ? [t("MD5 已匹配")] : []),
        ...(song ? [] : [t("谱面包缺少音频")]),
      ].join(" · "),
    );
  }
  showResults(false);
  if (replay.autoplay) togglePlay();
  else paint();
}

function evaluateReplay({ originalMap, replay }, mode) {
  const mods = replayMods(replay, mode);
  const map =
    mode === "lazer"
      ? lazerBeatmap(originalMap, mods)
      : replay.client === "lazer"
        ? lazerBeatmap(
            originalMap,
            mods.filter(({ acronym }) => acronym !== "MR"),
          )
        : originalMap;
  const simulation = simulate(map, replay, mode);
  const rate =
    replay.client === "lazer" ? rateMod(mods) : trackRate(replay.mods);
  const effects = prepareReplayEffects(simulation, rate, replay.seed);
  const hitWindows =
    mode === "lazer"
      ? lazerHitWindows(map.od, mods)
      : stableHitWindows(map.od, replay.mods);
  return {
    map,
    simulation,
    effects,
    hitWindows,
    mods,
    scoringMode: mode,
    adjustPitch: adjustPitch(mods),
    hitErrorArrowAt: prepareHitErrorArrow(simulation.hits, hitWindows[4], rate),
    lazerHitErrorArrowAt: prepareHitErrorArrow(
      simulation.hits,
      hitWindows[4],
      rate,
      true,
    ),
  };
}

function updateScoringCompatibility() {
  const unsupported =
    model.replay.client === "lazer" ? unsupportedLazerMods(model.mods) : [];
  const details = [];
  if (model.scoringMode === "stable" && model.replay.client === "lazer")
    details.push(t("使用 stable 规则重算 lazer 输入。"));
  if (unsupported.length)
    details.push(
      t("部分模组尚未完整模拟：{mods}", {
        mods: unsupported.map(({ acronym }) => acronym).join(", "),
      }),
    );
  scoringCompatibility.textContent = details.join(" ");
  scoringCompatibility.hidden = !details.length;
}

async function switchScoringMode() {
  const previous = model;
  if (!previous || previous.scoringMode === modeFor(previous.replay)) {
    scoringRevision++;
    return;
  }
  const revision = ++scoringRevision;
  const next = {
    ...previous,
    ...evaluateReplay(previous, modeFor(previous.replay)),
  };
  let overlay;
  let sounds;
  let skinAtStart;
  do {
    skinAtStart = skinRevision;
    [overlay, sounds] = await Promise.all([
      loadSkinDisplay(
        skin,
        next.replay.mods,
        next.mods,
        digitProfile(),
        next.scoringMode,
      ),
      prepareReplaySounds(next, skin, diagnostics.log),
    ]);
    if (revision !== scoringRevision || model !== previous) return;
  } while (skinAtStart !== skinRevision);
  const time = clock.time();
  const playing = clock.playing;
  const results = showingResults;
  const url = clock.url;
  const assets = renderer.assets;
  model = next;
  applySkin(assets, overlay, sounds);
  syncScrollControls();
  const begin = next.map.first - 2200;
  const end =
    next.simulation.failureTime ??
    Math.max(next.map.last + 1250, next.replay.endTime);
  clock.load(url, begin, end, previewRate(), !next.adjustPitch);
  clock.seek(Math.max(begin, Math.min(time, end)));
  controls.progress.min = String(begin);
  controls.progress.max = String(end);
  if (playing) clock.play();
  populateResults(next.replay, next.map, model.background?.src);
  showResults(results);
  updateScoringCompatibility();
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
    const archive = await acquireBeatmap(
      task.replay.hash,
      task.signal,
      local,
      setId,
    );
    await installModel(task, archive, "谱面已载入");
  } catch (error) {
    showMapError(task, error);
  }
}

function showMapError(task, error) {
  if (current !== task) return;
  setStatus(error, true);
  if (model) return;
  mapRecovery.hidden = false;
  populateResults(
    task.replay,
    {
      metadata: { Title: task.label },
      first: 0,
      last: task.replay.endTime,
    },
    "",
  );
  controls.resultsButton.disabled = false;
}

async function selectReplay(read, label) {
  const activeArchive = model?.archive;
  const task = nextTask(null);
  task.label = label;
  if (!model) resetPlayer();
  setStatus("正在读取回放及查找谱面…");
  try {
    task.replay = await loadReplay(await read());
    if (current !== task) return;
    if (activeArchive?.hash === task.replay.hash) {
      await installModel(task, activeArchive, "已复用当前谱面");
    } else {
      if (model) resetPlayer();
      await findMap(task);
    }
  } catch (error) {
    if (current === task)
      setStatus(() => errorText(error) || t("回放文件无法读取。"), true);
  }
}

function updateReplayPicker() {
  byId("change-replay-label").textContent = t(
    model?.replay.autoplay ? "添加玩家回放" : "更换回放",
  );
}

function chooseAutoDifficulty(task, difficulties) {
  const rows = document.createDocumentFragment();
  for (const [index, { name, map }] of difficulties.entries()) {
    const item = document.createElement("li");
    const choice = document.createElement("button");
    choice.type = "submit";
    choice.value = String(index);
    choice.className = "difficulty-choice soft-action";
    choice.textContent = titleFor(map);
    const path = name.replace(/\\/g, "/");
    const separator = path.lastIndexOf("/");
    if (separator > 0) {
      const detail = document.createElement("span");
      detail.className = "difficulty-path";
      detail.textContent = path.slice(0, separator);
      choice.append(detail);
    }
    item.append(choice);
    rows.append(item);
  }
  byId("auto-difficulty-list").replaceChildren(rows);
  autoDifficultyDialog.returnValue = "";
  return new Promise((resolve) => {
    const cancel = () => autoDifficultyDialog.close();
    task.signal.addEventListener("abort", cancel, { once: true });
    autoDifficultyDialog.addEventListener(
      "close",
      () => {
        task.signal.removeEventListener("abort", cancel);
        const choice = autoDifficultyDialog.returnValue;
        resolve(choice ? (difficulties[Number(choice)] ?? null) : null);
      },
      { once: true },
    );
    autoDifficultyDialog.showModal();
  });
}

async function importAutoplay(source) {
  const activeArchive = model?.archive;
  const task = nextTask(null);
  setStatus("正在读取自动演奏谱面…");
  try {
    const beatmaps = await openAutoplayBeatmaps(source);
    if (current !== task) return;
    const { difficulties } = beatmaps;
    const selected =
      difficulties.length === 1
        ? difficulties[0]
        : await chooseAutoDifficulty(task, difficulties);
    if (current !== task) return;
    if (!selected) {
      setStatus("");
      return;
    }
    let archive = await beatmaps.read(selected);
    if (current !== task) return;
    if (
      !source.archive &&
      !source.folder &&
      source.files.length === 1 &&
      (archive.map.audio || archive.map.background)
    ) {
      const reusable =
        activeArchive?.hash === archive.hash &&
        (activeArchive.audio || activeArchive.background);
      if (reusable) archive = activeArchive;
      else {
        setStatus("正在匹配谱面的音乐和背景…");
        archive =
          (await acquireAutoplayMedia(archive, task.signal, local)) || archive;
      }
    }
    if (current !== task) return;
    task.replay = createAutoplayReplay(archive);
    await installModel(task, archive, "自动演奏");
  } catch (error) {
    if (current === task) setStatus(error, true);
  }
}

function mapArchive(file) {
  if (file.size > MAX_BEATMAP_PACKAGE)
    throw new LocalizedError("谱面包超过 256 MiB。");
  return {
    name: file.name,
    async read(hash) {
      return readBeatmapArchive(new Uint8Array(await file.arrayBuffer()), hash);
    },
  };
}

function folderName(files) {
  return files[0].webkitRelativePath?.split("/")[0] || t("本地文件夹");
}

async function importMap(source) {
  if (mapRecovery.hidden || !current?.replay) return;
  const { replay, label } = current;
  const task = nextTask(replay);
  task.label = label;
  setStatus(() => t("正在匹配「{name}」中的谱面…", { name: source.name }));
  try {
    const archive = await source.read(replay.hash);
    await installModel(task, archive, "导入的谱面");
  } catch (error) {
    showMapError(task, error);
  }
}

async function setSkin(next, custom) {
  const revision = ++skinRevision;
  skin = next;
  next.fallback = custom ? defaultSkin : null;
  diagnostics.log("info", t("皮肤"), custom ? skin.name : t("内置皮肤"));
  selectedCustomSkin = custom;
  updateSkinControls();
  const activeModel = model;
  if (activeModel) {
    const [assets, overlay, sounds] = await Promise.all([
      renderer.prepare(next, model.map.keys, digitProfile(next)),
      loadSkinDisplay(
        next,
        activeModel.replay.mods,
        activeModel.mods,
        digitProfile(next),
        activeModel.scoringMode,
      ),
      prepareReplaySounds(activeModel, next, diagnostics.log),
    ]);
    if (revision !== skinRevision || model !== activeModel) return;
    applySkin(assets, overlay, sounds);
    updateResultNumbers();
    paint();
  }
}

function updateSkinControls() {
  skinProfileOption.hidden = !selectedCustomSkin || skin.format !== "stable";
  const name = selectedCustomSkin ? skin.name : t("内置皮肤");
  const saveError = skinSaveFailed ? t("浏览器无法保存皮肤") : "";
  const status = skinSaved ? t("已保存在此浏览器") : saveError;
  byId("skin-name").textContent = name;
  const homeSkinName = byId("home-skin-name");
  homeSkinName.textContent =
    selectedCustomSkin && status ? `${name} · ${status}` : name;
  homeSkinName.title = homeSkinName.textContent;
  byId("home-skin-picker").textContent = t(
    selectedCustomSkin ? "更换皮肤" : "导入皮肤",
  );
  const unsupported = skin.lazer?.unsupported || [];
  byId("skin-storage-status").textContent = [
    saveError,
    ...(unsupported.length
      ? [
          t("此皮肤含暂未支持的组件：{components}", {
            components: unsupported.join(", "),
          }),
        ]
      : []),
  ]
    .filter(Boolean)
    .join(" ");
  byId("reset-skin").hidden = !selectedCustomSkin;
}

function saveSkinPreference() {
  const remember = rememberSkin.checked;
  const source = remember ? skinSource : null;
  const preference = { remember, ...source, name: source ? skin.name : "" };
  const write = pendingSkinWrite
    .catch(() => {})
    .then(() => writeSkinPreference(preference));
  pendingSkinWrite = write;
  void write.then(
    () => {
      if (write !== pendingSkinWrite) return;
      skinSaved = Boolean(source) && skinSource === source;
      skinSaveFailed = false;
      updateSkinControls();
    },
    () => {
      if (write !== pendingSkinWrite) return;
      skinSaveFailed = true;
      updateSkinControls();
      diagnostics.log("warn", t("皮肤缓存写入失败"));
    },
  );
}

function readSkin(source, label) {
  return source.archive
    ? source.archive.arrayBuffer().then((data) => Skin.fromArchive(data, label))
    : Skin.fromFolder(source.folder, label);
}

async function importSkin(source, label) {
  const selection = ++skinSelection;
  try {
    const next = await readSkin(source, label);
    if (selection !== skinSelection) return;
    skinSource = source;
    skinSaved = false;
    skinSaveFailed = false;
    const applied = setSkin(next, true);
    saveSkinPreference();
    await applied;
  } catch (error) {
    if (selection === skinSelection) setStatus(error, true);
  }
}

async function restoreSkin() {
  const selection = skinSelection;
  try {
    const saved = await readSkinPreference();
    if (!saved || selection !== skinSelection) return;
    rememberSkin.checked = saved.remember;
    if (!saved.remember || !(saved.archive || saved.folder)) return;
    const source = saved.archive
      ? { archive: saved.archive }
      : { folder: saved.folder };
    const next = await readSkin(source, saved.name);
    if (selection !== skinSelection) return;
    skinSource = source;
    skinSaved = true;
    await setSkin(next, true);
  } catch (error) {
    diagnostics.log("warn", t("皮肤缓存读取失败"), error);
  }
}

async function routeFiles(files) {
  const byExtension = (extensions) =>
    [...files].find((file) => extensions.test(file.name));
  const replay = byExtension(/\.osr$/i);
  if (replay) return selectReplay(() => replay.arrayBuffer(), replay.name);
  const archive = byExtension(/\.osz$/i);
  const customSkin = byExtension(/\.(osk|zip)$/i);
  if (archive) {
    return mapRecovery.hidden
      ? importAutoplay({ archive })
      : importMap(mapArchive(archive));
  }
  if (byExtension(/\.osu$/i)) return importAutoplay({ files });
  if (customSkin) {
    if (customSkin.size > MAX_SKIN_PACKAGE)
      setStatus("皮肤压缩包超过 128 MiB。", true);
    else await importSkin({ archive: customSkin }, customSkin.name);
    return;
  }
  setStatus("请拖入 .osr、.osz 或 .osu 文件。", true);
}

function togglePlay() {
  if (!model) return;
  if (clock.playing) clock.pause();
  else {
    soundPlayer.enable();
    showResults(false);
    clock.play();
  }
  updatePlayButton();
  diagnostics.log("info", t(clock.playing ? "播放回放" : "暂停回放"));
  paint();
}

for (const input of ["replay-file", "map-file", "skin-file"]) {
  byId(input).addEventListener("change", (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length)
      void routeFiles(files).catch((error) => setStatus(error, true));
  });
}
for (const [input, open] of [
  [
    "auto-file",
    (files) =>
      importAutoplay({
        archive: files.find((file) => /\.osz$/i.test(file.name)),
        files,
      }),
  ],
  ["auto-folder", (files) => importAutoplay({ files, folder: true })],
  [
    "map-folder",
    (files) =>
      importMap({
        name: folderName(files),
        read: (hash) => readBeatmapFolder(files, hash),
      }),
  ],
  [
    "skin-folder",
    async (files) =>
      importSkin({ folder: skinFolderAssets(files) }, folderName(files)),
  ],
]) {
  byId(input).addEventListener("change", (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length) void open(files).catch((error) => setStatus(error, true));
  });
}
for (const id of ["choose-replay", "open-replay"]) {
  byId(id).addEventListener("click", () => byId("replay-file").click());
}
let importKind;
function updateImportText() {
  if (!importKind) return;
  const importingMap = importKind === "map";
  const importingAuto = importKind === "auto";
  byId("import-title").textContent = t(
    importingAuto ? "导入谱面" : importingMap ? "导入本地谱面" : "导入皮肤",
  );
  byId("import-hint").textContent = t(
    importingAuto
      ? "支持 .osu、.osz 或谱面文件夹"
      : importingMap
        ? "支持 .osz 或原始谱面文件夹"
        : "压缩包支持 .osk 和 .zip",
  );
  byId("import-archive").textContent = t(
    importingAuto ? "选择文件" : "选择压缩包",
  );
}

for (const button of app.querySelectorAll("[data-import]")) {
  button.addEventListener("click", () => {
    importKind = button.dataset.import;
    const importingMap = importKind === "map";
    if (importingMap && mapRecovery.hidden) return;
    updateImportText();
    byId("skin-preferences").hidden = importKind !== "skin";
    importDialog.showModal();
  });
}
for (const [button, suffix] of [
  ["import-archive", "file"],
  ["import-folder", "folder"],
]) {
  byId(button).addEventListener("click", () => {
    importDialog.close();
    byId(`${importKind}-${suffix}`).click();
  });
}
byId("show-recorded").addEventListener("click", () => {
  if (resultDetails) showResults(true);
});
const drop = byId("choose-replay");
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
  if (
    importDialog.open ||
    autoDifficultyDialog.open ||
    exportDialog.open ||
    siteDocs.open
  )
    return;
  void routeFiles(event.dataTransfer.files).catch((error) =>
    setStatus(error, true),
  );
});

controls.play.addEventListener("click", togglePlay);
avatarButton.addEventListener("click", () => avatarInput.click());
avatarInput.addEventListener("change", async () => {
  const file = avatarInput.files?.[0];
  avatarInput.value = "";
  const replay = model?.replay;
  if (!file || !replay) return;
  const selection = Symbol();
  replay.avatarSelection = selection;
  const image =
    ["image/png", "image/jpeg", "image/webp"].includes(file.type) &&
    file.size <= 8 * 1024 * 1024 &&
    (await readLazerAvatar(file));
  if (
    model?.replay !== replay ||
    !skinDisplay ||
    replay.avatarSelection !== selection
  )
    return;
  if (!image || Math.max(image.width, image.height) > 4096) {
    setStatus(
      () =>
        t(
          "请选择不超过 8 MiB、边长不超过 4096 像素的 PNG、JPEG 或 WebP 图片。",
        ),
      true,
    );
    return;
  }
  replay.localAvatar = image;
  skinDisplay.avatar = image;
  refreshLazerResult(false);
  paint();
});
exportButton.addEventListener("click", () => {
  if (!model || !skinDisplay) return;
  clock.pause();
  soundPlayer.stop();
  updatePlayButton();
  paint();
  videoExport.open({
    model,
    musicVolume,
    soundVolume: soundPlayer.volume,
    skin: { ...skinDisplay },
    profile: digitProfile(),
    scrollSpeed: renderer.scrollSpeed,
    scrollDirection: renderer.scrollDirection,
    fullFlashlightView: renderer.fullFlashlightView,
    originalSpeed: controls.originalSpeed.checked,
    range: {
      begin: clock.begin,
      end: clock.end,
      rate: model.effects.rate,
      failureTime: model.simulation.failureTime,
    },
    result: {
      title: byId("result-title").textContent,
      creator: byId("result-creator").textContent,
      byline: byId("result-byline").textContent,
      graph: byId("result-graph"),
      score: replayScore(
        model.replay,
        model.scoringMode,
        computedResults ? model.simulation : null,
      ),
    },
  });
});
controls.progress.addEventListener("input", () => {
  showResults(false);
  clock.seek(Number(controls.progress.value));
  paint();
});
controls.progress.addEventListener("change", () =>
  diagnostics.log("debug", t("定位"), `${controls.progress.value} ms`),
);
controls.originalSpeed.addEventListener("change", () => {
  if (!model) return;
  if (controls.originalSpeed.checked) setPlaybackSpeed(1);
  else updatePreviewRate();
  syncModControls();
  paint();
});
controls.fullFlashlightView.addEventListener("change", () => {
  if (!model) return;
  renderer.fullFlashlightView = controls.fullFlashlightView.checked;
  syncModControls();
  paint();
});
skinProfile.addEventListener("change", () => {
  diagnostics.log("info", t("皮肤兼容"), skinProfile.value);
  if (selectedCustomSkin && skin.format === "stable")
    void setSkin(skin, true).catch((error) => setStatus(error, true));
});
audio.addEventListener("error", () => {
  if (audio.error)
    diagnostics.log(
      "error",
      t("音频"),
      audio.error.message || audio.error.code,
    );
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
  if (controls.results.dataset.lazerResult === "true") return;
  if (event.pointerType !== "mouse" || !skinDisplay || !skinDisplay.cursor)
    return;
  const rect = display.getBoundingClientRect();
  rankingCursor.style.left = `${((event.clientX - rect.left) * 1920) / rect.width}px`;
  rankingCursor.style.top = `${((event.clientY - rect.top) * 1080) / rect.height}px`;
  rankingCursor.hidden = false;
  controls.results.classList.add("cursor-active");
});
controls.results.addEventListener("pointerleave", hideRankingCursor);
rankingBack.addEventListener("click", () => {
  showResults(false);
  paint();
});
byId("result-recorded").addEventListener("click", () => {
  computedResults = false;
  updateResultNumbers();
});
scoringMode.addEventListener(
  "change",
  () => void switchScoringMode().catch((error) => setStatus(error, true)),
);
byId("result-recomputed").addEventListener("click", () => {
  computedResults = true;
  updateResultNumbers();
});
byId("close-replay").addEventListener("click", () => {
  current?.controller.abort();
  current = null;
  resetPlayer();
  if (diagnostics.enabled) diagnostics.setEnabled(false);
  setStatus("");
  if (document.fullscreenElement === app)
    void document.exitFullscreen().catch(() => {});
  byId("choose-replay").focus();
});
byId("hide-controls").addEventListener("click", toggleClean);
const viewport = document.querySelector(".viewport");
let progressDrag = null;
let suppressStageClick = false;
function stagePoint(event) {
  const { left, top, width, height } = stage.getBoundingClientRect();
  return [
    ((event.clientX - left) * WIDTH) / width,
    ((event.clientY - top) * 480) / height,
  ];
}
function skinProgressAt(event, throughBackdrop = false) {
  if (
    (event.target !== stage &&
      !(
        throughBackdrop &&
        event.target.closest("#transport") &&
        !event.target.closest("button, input, select, label")
      )) ||
    !model ||
    showingResults ||
    app.classList.contains("clean-frame")
  )
    return null;
  return renderer.lazerHud?.progressAt(...stagePoint(event));
}
app.addEventListener("pointermove", (event) => {
  if (event.pointerType !== "mouse" || !renderer.lazerHud) return;
  const point = skinProgressAt(event, true) ? stagePoint(event) : undefined;
  renderer.lazerHud.setProgressHover(point, performance.now());
});
app.addEventListener("pointerleave", () =>
  renderer.lazerHud?.setProgressHover(undefined, performance.now()),
);
stage.addEventListener("pointerdown", (event) => {
  suppressStageClick = false;
  if (event.button !== 0) return;
  const timeAt = skinProgressAt(event);
  if (!timeAt) return;
  progressDrag = { pointer: event.pointerId, timeAt };
  suppressStageClick = true;
  stage.setPointerCapture(event.pointerId);
  clock.seek(timeAt(...stagePoint(event)));
  paint();
});
stage.addEventListener("pointermove", (event) => {
  if (progressDrag?.pointer !== event.pointerId) {
    stage.style.cursor = skinProgressAt(event) ? "pointer" : "";
    return;
  }
  clock.seek(progressDrag.timeAt(...stagePoint(event)));
  paint();
});
stage.addEventListener("lostpointercapture", (event) => {
  if (progressDrag?.pointer === event.pointerId) progressDrag = null;
});
viewport.addEventListener("click", (event) => {
  if (event.target !== stage && event.target !== viewport) return;
  if (suppressStageClick) {
    suppressStageClick = false;
    return;
  }
  if (app.classList.contains("clean-frame")) toggleClean();
  else if (!preview.closePanel()) togglePlay();
});
byId("watch-again").addEventListener("click", () => {
  if (!model) {
    showResults(false);
    return;
  }
  clock.seek(clock.begin);
  togglePlay();
});
function activeScrollSpeed() {
  const settings = model && renderer.scrollSettings;
  return settings?.recordedScale != null
    ? settings.value
    : (renderer.scrollSpeed ?? DEFAULT_SCROLL_SPEED);
}

function syncScrollControls(value = activeScrollSpeed()) {
  controls.scroll.value = String(value);
  updateSliderFill(controls.scroll);
  controls.scrollValue.value = String(value);
}

function setScrollSpeed(value) {
  renderer.scrollSpeed = clampScrollSpeed(value);
  try {
    localStorage.setItem(scrollSpeedKey, String(renderer.scrollSpeed));
  } catch {
    // Keep the current session's selection if saving fails.
  }
  syncScrollControls(renderer.scrollSpeed);
  paint();
}

controls.scroll.addEventListener("input", () => {
  setScrollSpeed(controls.scroll.valueAsNumber);
});
controls.scroll.addEventListener("change", () => {
  // Let keyboard users make repeated adjustments before leaving the slider.
  if (!controls.scroll.matches(":focus-visible")) syncScrollControls();
});
controls.scroll.addEventListener("blur", () => syncScrollControls());
controls.scrollValue.addEventListener("input", () => {
  if (
    controls.scrollValue.validity.valid &&
    controls.scrollValue.value !== ""
  ) {
    setScrollSpeed(controls.scrollValue.valueAsNumber);
  }
});
controls.scrollValue.addEventListener("change", () => {
  const value = controls.scrollValue.valueAsNumber;
  if (Number.isFinite(value)) setScrollSpeed(value);
  syncScrollControls();
});
controls.scrollValue.addEventListener("blur", () => syncScrollControls());
syncScrollControls();
scrollDirection.addEventListener("change", () => {
  const direction = scrollDirection.value;
  renderer.setScrollDirection(direction);
  try {
    localStorage.setItem(scrollDirectionKey, direction);
  } catch {
    // Keep the current session's selection if saving fails.
  }
  if (model) {
    controls.hud.dataset.upsideDown = String(renderer.stage.upsideDown);
    paint();
  }
});
byId("fullscreen").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await app.requestFullscreen();
  } catch {
    setStatus("此浏览器无法进入全屏。", true);
  }
});
function updateFullscreenButton() {
  const label = t(document.fullscreenElement ? "退出全屏" : "全屏");
  byId("fullscreen").setAttribute("aria-label", label);
  byId("fullscreen").title = label;
}
document.addEventListener("fullscreenchange", updateFullscreenButton);
document.addEventListener("keydown", (event) => {
  if (
    siteDocs.open ||
    importDialog.open ||
    autoDifficultyDialog.open ||
    exportDialog.open
  )
    return;
  if (event.key === "Escape") {
    if (!preview.isSelecting()) preview.closePanel(true);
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
    if (!byId("result-recorded").disabled) computedResults = !computedResults;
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
  const { replay, label } = current;
  const task = nextTask(replay);
  task.label = label;
  setStatus("正在获取指定谱面集…");
  void findMap(task, id);
});
byId("reset-skin").addEventListener("click", () => {
  skinSelection++;
  skinSource = null;
  skinSaved = false;
  skinSaveFailed = false;
  void setSkin(defaultSkin, false);
  saveSkinPreference();
});
rememberSkin.addEventListener("change", () => {
  if (!rememberSkin.checked) skinSaved = false;
  skinSaveFailed = false;
  updateSkinControls();
  saveSkinPreference();
});

async function loadDefaultAssets() {
  try {
    const response = await fetch("./default-skin/manifest.json");
    if (!response.ok) throw new LocalizedError("缺少内置皮肤清单。");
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
    await setSkin(selectedCustomSkin ? skin : defaultSkin, selectedCustomSkin);
  } catch (error) {
    setStatus(
      () => t("内置皮肤无法载入：{error}", { error: errorText(error) }),
      true,
    );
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
          if (!source.ok) throw new LocalizedError("工作区样例无法读取。");
          return source.arrayBuffer();
        }, sample.title);
      });
      byId("samples").append(button);
      byId("sample-panel").hidden = false;
    });
  } catch (error) {
    setStatus(
      () => t("工作区样例无法载入：{error}", { error: errorText(error) }),
      true,
    );
  }
}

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
onLanguageChange(() => {
  renderStatus();
  updatePlayButton();
  updateResultsButton();
  updateFullscreenButton();
  updateSkinControls();
  updateImportText();
  updateReplayPicker();
  updatePreviewAudioStatus();
  if (model) {
    syncModControls();
    updateScoringCompatibility();
  }
});
void loadDefaultAssets();
setupSiteDocs(siteDocs);
void loadRepositoryStars(byId("github-repository"), byId("github-stars"));
void loadVisitorCount(byId("visitor-status"));
const rememberedSkin = restoreSkin();
void localExamples();
requestAnimationFrame(animationLoop);
