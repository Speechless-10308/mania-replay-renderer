const unit = 1080 / 480;
const numberZoom = 1.12 * (1080 / 768);

export const rankingScore = {
  x: 220 * unit,
  y: 94 * unit,
  zoom: 1.3 * (1080 / 768),
  centered: true,
};
export const rankingCombo = { x: 15 * unit, y: 330 * unit, zoom: numberZoom };
export const rankingAccuracy = {
  x: 194 * unit,
  y: rankingCombo.y,
  zoom: numberZoom,
};

export const rankingHitOrder = [300, 320, 200, 100, 50, 0];

export function rankingHitPosition(index) {
  const left = (index % 2) * 200 * unit;
  const top = (160 + Math.floor(index / 2) * 60) * unit - 50;
  return {
    left,
    top,
    number: { x: 80 * unit, y: 50 - 16 * unit, zoom: numberZoom },
  };
}

export function rankingNumberOptions({ centered }, profile) {
  return {
    ranking: true,
    fixed: centered,
    overlap: centered ? -2 : undefined,
    profile,
  };
}

export function rankingNumberOrigin(placement, run) {
  const { x, y, zoom, centered } = placement;
  return centered && run
    ? { x: x - (run.width * zoom) / 2, y: y - (run.height * zoom) / 2 }
    : { x, y };
}
