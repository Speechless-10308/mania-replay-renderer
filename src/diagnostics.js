const logLimit = 200;
const refreshInterval = 500;
const frameHistory = 5000;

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

export function createDiagnostics(panel, toggle, status) {
  const metrics = panel.querySelector("#diagnostics-metrics");
  const output = panel.querySelector("#diagnostics-log");
  const feedback = panel.querySelector("#diagnostics-feedback");
  const logs = [];
  let logsChanged = false;
  let sampleStart = null;
  let frames = 0;
  let frameTotal = 0;
  let paintTime = 0;
  let lastFrame = null;
  const gaps = [];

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
        feedback.textContent = "日志已复制";
      } catch {
        output.focus();
        output.select();
        feedback.textContent = "日志已选中，可手动复制";
      }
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
      metrics.textContent = `${Math.round(fps)} FPS · 1% Low ${low} · 最长帧 ${longest}\n绘制 CPU ${average} · 已绘制 ${frameTotal} 帧\n${status()}`;
      frames = 0;
      paintTime = 0;
      sampleStart = now;
      flushLogs();
    },
  };
}
