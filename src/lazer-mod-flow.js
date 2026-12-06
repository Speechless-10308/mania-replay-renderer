// HUDOverlay starts expanded and gives ModDisplay 500 ms to contract.
import { clamp01 } from "./replay-effects.js";

export const lazerModSize = 48;
export const lazerModExpandedGap = 5;
export const lazerModContractedGap = -25;
export const lazerHudMargin = 10;
export const lazerScreenUnit = 1080 / 768;

export function lazerModGap(time, firstNote, rate) {
  const elapsed = (time - firstNote + 2200) / rate;
  const remaining = 1 - clamp01((elapsed - 1200) / 500);
  return (
    lazerModContractedGap +
    (lazerModExpandedGap - lazerModContractedGap) * remaining ** 5
  );
}

export function lazerModTop(bottom) {
  const available = 768 - lazerModSize - 2 * lazerHudMargin;
  return (
    (Math.max(0, Math.min(bottom, available)) + lazerHudMargin) *
    lazerScreenUnit
  );
}
