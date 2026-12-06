export function setupPreviewControls(
  app,
  { overSkinProgress = () => false } = {},
) {
  const find = (id) => app.querySelector(`#${id}`);
  const chrome = find("preview-chrome");
  const tools = find("preview-tools");
  const topBar = find("preview-top");
  const diagnosticsToggle = find("toggle-diagnostics");
  const diagnostics = find("diagnostics");
  const transport = find("transport");
  const transportToggle = find("toggle-transport");
  const canDetectPicker = CSS.supports("selector(select:open)");
  const panels = {
    left: {
      panel: find("files-drawer"),
      toggle: find("toggle-files"),
      close: find("close-files"),
    },
    right: {
      panel: find("replay-drawer"),
      toggle: find("toggle-drawer"),
      close: find("close-drawer"),
    },
  };
  let openSide = null;
  let pinned = false;
  let suppressed = null;
  let transportPinned = false;

  function isSelecting() {
    return canDetectPicker && Boolean(chrome.querySelector("select:open"));
  }

  function showPanel(side, keepOpen = false) {
    pinned = keepOpen;
    if (openSide === side) return;
    openSide = side;
    app.classList.toggle("panel-open", Boolean(side));
    for (const [name, { panel, toggle }] of Object.entries(panels)) {
      panel.hidden = name !== side;
      panel.inert = panel.hidden;
      toggle.setAttribute("aria-expanded", String(name === side));
    }
  }

  function closePanel(restoreFocus = false) {
    if (!openSide) return false;
    const side = openSide;
    suppressed = side;
    showPanel(null);
    if (restoreFocus) panels[side].toggle.focus();
    return true;
  }

  function showTransport(show) {
    if (app.classList.contains("show-transport") === show) return;
    app.classList.toggle("show-transport", show);
    transportToggle.setAttribute("aria-expanded", String(show));
  }

  function reset() {
    showPanel(null);
    suppressed = null;
    transportPinned = false;
    showTransport(false);
    app.classList.remove("show-top-controls");
  }

  for (const [side, { toggle, close }] of Object.entries(panels)) {
    toggle.addEventListener("click", () => {
      transportPinned = false;
      showTransport(false);
      showPanel(side, true);
      close.focus();
    });
    close.addEventListener("click", () => closePanel(true));
  }
  transportToggle.addEventListener("click", () => {
    transportPinned = !transportPinned;
    showTransport(transportPinned);
  });

  app.addEventListener("pointermove", (event) => {
    if (
      chrome.hidden ||
      app.classList.contains("clean-frame") ||
      event.pointerType !== "mouse" ||
      isSelecting() ||
      event.target.closest("dialog")
    )
      return;
    const { left, top, width, height } = app.getBoundingClientRect();
    const x = event.clientX - left;
    const y = event.clientY - top;
    const overDiagnostics = diagnostics.contains(event.target);
    const atTop =
      !overDiagnostics &&
      (y < Math.min(72, height * 0.25) || topBar.contains(event.target));
    app.classList.toggle("show-top-controls", atTop);
    if (tools.hidden) return;

    const overPanel = openSide && panels[openSide].panel.contains(event.target);
    const overProgress = overSkinProgress(event);
    const atBottom =
      !overDiagnostics &&
      (height - y < Math.min(96, height * 0.25) ||
        transport.contains(event.target));
    if (!pinned && !overPanel) {
      const sideWidth = width * 0.3;
      const side =
        atTop || atBottom || overDiagnostics || overProgress
          ? null
          : x < sideWidth
            ? "left"
            : width - x < sideWidth
              ? "right"
              : null;
      if (side !== suppressed) suppressed = null;
      showPanel(side === suppressed ? null : side);
    }
    showTransport(
      !openSide && (transportPinned || (atBottom && !overProgress)),
    );
  });

  app.addEventListener("pointerleave", (event) => {
    if (
      event.pointerType !== "mouse" ||
      isSelecting() ||
      app.querySelector("dialog[open]")
    )
      return;
    app.classList.remove("show-top-controls");
    suppressed = null;
    if (!pinned) showPanel(null);
    showTransport(!openSide && transportPinned);
  });

  return {
    closePanel,
    isSelecting,
    reset,
    setState(visible, interactive) {
      if (chrome.hidden === !visible && tools.hidden === !interactive) return;
      reset();
      chrome.hidden = !visible;
      tools.hidden = !interactive;
      diagnosticsToggle.hidden = !interactive;
    },
  };
}
