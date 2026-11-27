import { checkEncodingSupport, readVideoSettings } from "./export-settings.js";
import { FLASHLIGHT, NIGHTCORE } from "./format.js";
import { errorText, t } from "./i18n.js";
import { onLanguageChange } from "./locale-controls.js";

const pickerQuickAbort = 400;

function durationLabel(seconds) {
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

export function setupVideoExport(log) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId("export-dialog");
  const form = byId("export-form");
  const fields = byId("export-controls");
  const advanced = byId("export-advanced");
  const startButton = byId("start-export");
  const cancelButton = byId("cancel-export");
  const closeButton = byId("close-export");
  const status = byId("export-status");
  const progress = byId("export-progress");
  const download = byId("download-export");
  const stream = byId("export-to-disk");
  const supportsDisk =
    window.isSecureContext && typeof window.showSaveFilePicker === "function";
  byId("export-save-option").hidden = !supportsDisk;

  let snapshot;
  let modulePromise;
  let timer;
  let revision = 0;
  let ready;
  let active;
  let downloadUrl;
  let statusMessage = "";

  const renderStatus = () => {
    status.textContent =
      typeof statusMessage === "function" ? statusMessage() : t(statusMessage);
  };
  onLanguageChange(renderStatus);

  function showStatus(message, error = false) {
    statusMessage = message;
    renderStatus();
    status.dataset.error = String(error);
  }

  async function prepare(id) {
    try {
      checkEncodingSupport();
      modulePromise =
        modulePromise ||
        import("./video-export.js").catch((error) => {
          modulePromise = null;
          throw error;
        });
      const engine = await modulePromise;
      if (id !== revision || !dialog.open) return;
      const settings = readVideoSettings(
        Object.fromEntries(new FormData(form)),
        snapshot.range,
      );
      const plan = await engine.chooseEncoder(
        settings,
        Boolean(snapshot.model.audio),
        Boolean(
          snapshot.model.sounds?.events.length ||
          snapshot.model.sounds?.applause,
        ),
      );
      if (id !== revision || !dialog.open) return;
      ready = { settings, plan, engine };
      const seconds = settings.totalFrames / settings.fps;
      const targetSize = Math.round(
        ((settings.bitrate + (plan.audioCodec ? 160000 : 0)) * seconds) /
          8 /
          1048576,
      );
      const soundtrack = plan.audioCodec
        ? ` + ${plan.audioCodec.toUpperCase()}`
        : "";
      const rateChanged =
        plan.audioCodec && settings.audio && settings.rate !== 1;
      const nightcore = snapshot.model.replay.mods & NIGHTCORE;
      showStatus(() =>
        [
          `${plan.format.label}${soundtrack}`,
          plan.format.extension.toUpperCase(),
          durationLabel(seconds),
          t("预计 {size} MiB", { size: Math.max(1, targetSize) }),
          ...(rateChanged ? [t(nightcore ? "NC 升调" : "保持原音高")] : []),
        ].join(" · "),
      );
      startButton.disabled = false;
    } catch (error) {
      if (id === revision && dialog.open)
        showStatus(() => errorText(error), true);
    }
  }

  function schedule(delay = 120) {
    ready = null;
    startButton.disabled = true;
    clearTimeout(timer);
    const id = ++revision;
    showStatus("正在检查浏览器编码能力…");
    timer = setTimeout(() => void prepare(id), delay);
  }

  function revokeDownload() {
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = null;
    download.hidden = true;
    download.removeAttribute("href");
  }

  function open(next) {
    if (active || dialog.open) return;
    if (!snapshot || snapshot.model !== next.model) {
      form.elements.namedItem("start").value = "";
      form.elements.namedItem("end").value = "";
      revokeDownload();
    }
    snapshot = next;
    form.elements.namedItem("start").placeholder = String(
      next.range.begin / 1000,
    );
    form.elements.namedItem("end").placeholder = String(next.range.end / 1000);
    form.elements.namedItem("audio").disabled = !next.model.audio;
    form.elements.namedItem("sounds").disabled =
      !next.model.sounds?.events.length && !next.model.sounds?.applause;
    const flashlight = form.elements.namedItem("fullFlashlightView");
    flashlight.disabled = !(next.model.replay.mods & FLASHLIGHT);
    flashlight.checked = Boolean(next.fullFlashlightView);
    byId("export-flashlight-option").hidden = flashlight.disabled;
    const originalSpeed = form.elements.namedItem("originalSpeed");
    originalSpeed.disabled = next.range.rate === 1;
    originalSpeed.checked = Boolean(next.originalSpeed);
    byId("export-original-speed-option").hidden = originalSpeed.disabled;
    progress.hidden = true;
    advanced.open = false;
    fields.parentElement.scrollTop = 0;
    dialog.showModal();
    schedule(0);
  }

  form.addEventListener("input", (event) => {
    if (!active && event.target !== stream) schedule();
  });
  form.addEventListener(
    "invalid",
    (event) => {
      if (advanced.contains(event.target)) advanced.open = true;
    },
    true,
  );
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (!active) return;
    event.preventDefault();
    active.abort();
  });
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    revision++;
    ready = null;
  });
  cancelButton.addEventListener("click", () => active?.abort());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!ready || active) return;
    const { settings, plan, engine } = ready;
    const title = snapshot.result.title
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
      .slice(0, 120);
    const filename = `${title || "mania-replay"}-${settings.height}p${settings.fps}.${plan.format.extension}`;
    const controller = new AbortController();
    active = controller;
    const direct = supportsDisk && stream.checked;
    fields.disabled = true;
    closeButton.disabled = true;
    startButton.disabled = true;
    startButton.hidden = true;
    cancelButton.hidden = false;
    progress.hidden = false;
    progress.max = settings.totalFrames;
    progress.value = 0;
    showStatus(direct ? "选择保存位置…" : "正在初始化本机渲染…");
    const started = performance.now();
    let fileStream;
    let fallback = false;
    const withFallback = (key, values) => () => {
      const message = t(key, values);
      return fallback
        ? `${message} · ${t("直接写入不可用，已改用普通下载")}`
        : message;
    };
    try {
      if (direct) {
        let selected = false;
        try {
          const file = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [
              {
                description: t("{format} 视频", {
                  format: plan.format.extension.toUpperCase(),
                }),
                accept: { [plan.format.mime]: [`.${plan.format.extension}`] },
              },
            ],
          });
          selected = true;
          if (!controller.signal.aborted)
            fileStream = await file.createWritable();
        } catch (error) {
          // Some browsers expose a picker that immediately rejects as canceled.
          if (
            controller.signal.aborted ||
            (!selected &&
              error.name === "AbortError" &&
              performance.now() - started >= pickerQuickAbort)
          )
            throw error;
          stream.checked = false;
          fallback = true;
          log("warn", t("直接写入不可用"), error);
        }
      }
      revokeDownload();
      showStatus(withFallback("正在初始化本机渲染…"));
      log(
        "info",
        t("视频导出"),
        "WebGL",
        plan.format.label,
        `${settings.width}×${settings.height} · ${settings.fps} FPS`,
      );
      let lastStatus = 0;
      const blob = await engine.exportReplay(snapshot, settings, plan, {
        signal: controller.signal,
        fileStream,
        onProgress(frames) {
          const now = performance.now();
          if (frames < settings.totalFrames && now - lastStatus < 180) return;
          lastStatus = now;
          progress.value = frames;
          if (frames === settings.totalFrames)
            showStatus(withFallback("正在完成编码并封装视频…"));
          else {
            const fps = Math.round(
              (frames * 1000) / Math.max(1, now - started),
            );
            showStatus(
              withFallback("已提交 {frames} / {total} 帧 · {fps} 帧/秒", {
                frames,
                total: settings.totalFrames,
                fps,
              }),
            );
          }
        },
      });
      progress.value = progress.max;
      if (blob) {
        downloadUrl = URL.createObjectURL(blob);
        download.href = downloadUrl;
        download.download = filename;
        download.hidden = false;
        download.focus();
      }
      log("info", t("视频导出完成"), filename);
      showStatus(
        withFallback(fileStream ? "已保存 {filename}" : "已封装 {filename}", {
          filename,
        }),
      );
    } catch (error) {
      const canceled = error.name === "AbortError";
      progress.hidden = true;
      showStatus(
        canceled
          ? "已取消导出。"
          : () => t("导出失败。 {error}", { error: errorText(error) }),
        !canceled,
      );
      log(canceled ? "info" : "error", t("视频导出"), error);
    } finally {
      active = null;
      fields.disabled = false;
      closeButton.disabled = false;
      cancelButton.hidden = true;
      startButton.hidden = false;
      startButton.disabled = false;
    }
  });

  return {
    open,
    reset() {
      if (dialog.open) return;
      snapshot = null;
      revokeDownload();
    },
  };
}
