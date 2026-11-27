import { t } from "./i18n.js";
import { onLanguageChange } from "./locale-controls.js";

const logLimit = 200;
const refreshInterval = 500;
const frameHistory = 5000;
const dragDirections = new Map([
  ["ArrowLeft", [-1, 0]],
  ["ArrowRight", [1, 0]],
  ["ArrowUp", [0, -1]],
  ["ArrowDown", [0, 1]],
]);

export function framePacing(gaps) {
  if (!gaps.length) return null;
  const sorted = gaps.slice().sort((a, b) => b - a);
  const worstCount = Math.ceil(sorted.length * 0.01);
  let worst = 0;
  for (let index = 0; index < worstCount; index++) worst += sorted[index];
  return { low: 1000 / (worst / worstCount), maxGap: sorted[0] };
}

function logText(value) {
  if (value instanceof Error) return value.stack || value.message;
  if (value && typeof value === "object") {
    try {
      return JSON.stringify(value) || String(value);
    } catch {
      return Object.prototype.toString.call(value);
    }
  }
  return String(value);
}

function setupDiagnosticsDrag(panel) {
  const area = panel.parentElement;
  const handle = panel.querySelector("[data-diagnostics-drag]");
  const margin = 8;
  let drag;

  function move(left, top) {
    if (panel.hidden || !panel.offsetWidth) return;
    const x = Math.max(
      margin,
      Math.min(left, area.clientWidth - panel.offsetWidth - margin),
    );
    const y = Math.max(
      margin,
      Math.min(top, area.clientHeight - panel.offsetHeight - margin),
    );
    if (x !== panel.offsetLeft) panel.style.left = `${x}px`;
    if (y !== panel.offsetTop) panel.style.top = `${y}px`;
  }

  const keepInBounds = () => move(panel.offsetLeft, panel.offsetTop);
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(keepInBounds);
    observer.observe(area);
    observer.observe(panel);
  } else {
    window.addEventListener("resize", keepInBounds);
  }

  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = {
      pointer: event.pointerId,
      x: event.clientX - panel.offsetLeft,
      y: event.clientY - panel.offsetTop,
    };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener("pointermove", (event) => {
    if (drag?.pointer !== event.pointerId) return;
    move(event.clientX - drag.x, event.clientY - drag.y);
  });
  handle.addEventListener("lostpointercapture", () => {
    drag = null;
  });
  handle.addEventListener("keydown", (event) => {
    const direction = dragDirections.get(event.key);
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 40 : 10;
    move(
      panel.offsetLeft + direction[0] * step,
      panel.offsetTop + direction[1] * step,
    );
  });
  return keepInBounds;
}

export function createDiagnostics(panel, toggle, status) {
  const metrics = panel.querySelector("#diagnostics-metrics");
  const output = panel.querySelector("#diagnostics-log");
  const feedback = panel.querySelector("#diagnostics-feedback");
  const keepInBounds = setupDiagnosticsDrag(panel);
  const logs = [];
  let logsChanged = false;
  let copyFeedback = "";
  let sampleStart = null;
  let frames = 0;
  let frameTotal = 0;
  let paintTime = 0;
  let lastFrame = null;
  const gaps = [];
  onLanguageChange(() => {
    if (!feedback.hidden) feedback.textContent = t(copyFeedback);
  });

  function flushLogs() {
    if (!logsChanged) return;
    const atEnd =
      output.scrollTop + output.clientHeight >= output.scrollHeight - 4;
    output.value = logs.join("\n");
    if (atEnd) output.scrollTop = output.scrollHeight;
    logsChanged = false;
  }

  function log(level, ...values) {
    const time = new Date().toISOString().slice(11, 23);
    const message = values.map(logText).join(" ").slice(0, 2000);
    logs.push(`[${time} UTC] ${level.toUpperCase()} ${message}`);
    if (logs.length > logLimit) logs.shift();
    logsChanged = true;
  }

  function setEnabled(enabled) {
    panel.hidden = !enabled;
    toggle.setAttribute("aria-expanded", String(enabled));
    feedback.hidden = true;
    sampleStart = null;
    frames = 0;
    frameTotal = 0;
    paintTime = 0;
    lastFrame = null;
    gaps.length = 0;
    if (enabled) {
      metrics.textContent = status();
      flushLogs();
      keepInBounds();
    }
  }

  panel.querySelector("#diagnostics-close").addEventListener("click", () => {
    setEnabled(false);
    toggle.focus();
  });
  panel.querySelector("#diagnostics-clear").addEventListener("click", () => {
    logs.length = 0;
    logsChanged = true;
    feedback.hidden = true;
    flushLogs();
  });
  panel
    .querySelector("#diagnostics-copy")
    .addEventListener("click", async () => {
      flushLogs();
      try {
        await navigator.clipboard.writeText(output.value);
        copyFeedback = "日志已复制";
      } catch {
        output.focus();
        output.select();
        copyFeedback = "日志已选中，可手动复制";
      }
      feedback.textContent = t(copyFeedback);
      feedback.hidden = false;
    });

  for (const level of ["debug", "log", "info", "warn", "error"]) {
    const write = console[level].bind(console);
    console[level] = (...values) => {
      write(...values);
      log(level, ...values);
    };
  }
  window.addEventListener("error", (event) =>
    log("error", event.error || event.message),
  );
  window.addEventListener("unhandledrejection", (event) =>
    log("error", "Promise", event.reason),
  );

  return {
    get enabled() {
      return !panel.hidden;
    },
    setEnabled,
    log,
    frame(duration) {
      frames++;
      frameTotal++;
      paintTime += duration;
    },
    refresh(now, playing) {
      if (playing) {
        if (lastFrame !== null && now > lastFrame)
          gaps.push({ time: now, span: now - lastFrame });
        lastFrame = now;
      } else {
        lastFrame = null;
        gaps.length = 0;
      }
      if (sampleStart === null) sampleStart = now;
      const elapsed = now - sampleStart;
      if (elapsed < refreshInterval) return;
      const fps = playing ? (frames * 1000) / elapsed : 0;
      const average = frames ? `${(paintTime / frames).toFixed(2)} ms` : "—";
      let expired = 0;
      while (expired < gaps.length && gaps[expired].time < now - frameHistory)
        expired++;
      if (expired) gaps.splice(0, expired);
      const pacing = framePacing(gaps.map(({ span }) => span));
      const low = pacing ? Math.round(pacing.low) : "—";
      const longest = pacing ? `${pacing.maxGap.toFixed(1)} ms` : "—";
      const timing = t("{fps} FPS · 1% Low {low} · 最长帧 {longest}", {
        fps: Math.round(fps),
        low,
        longest,
      });
      const rendering = t("绘制 CPU {average} · 已绘制 {frames} 帧", {
        average,
        frames: frameTotal,
      });
      metrics.textContent = `${timing}\n${rendering}\n${status()}`;
      frames = 0;
      paintTime = 0;
      sampleStart = now;
      flushLogs();
    },
  };
}
