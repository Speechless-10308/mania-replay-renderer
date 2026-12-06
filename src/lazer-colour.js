// osu.Game.Graphics.OsuColour and ColourUtils.SampleFromLinearGradient.
const starColours = [
  [0.1, "#aaaaaa"],
  [0.1, "#4290fb"],
  [1.25, "#4fc0ff"],
  [2, "#4fffd5"],
  [2.5, "#7cff4f"],
  [3.3, "#f6f05c"],
  [4.2, "#ff8068"],
  [4.9, "#ff4e6f"],
  [5.8, "#c645b8"],
  [6.7, "#6563de"],
  [7.7, "#18158e"],
  [9, "#000000"],
  [10, "#000000"],
];
const starText = [
  [9, "#f6f05c"],
  [9.9, "#ff8068"],
  [10.6, "#ff4e6f"],
  [11.5, "#c645b8"],
  [12.4, "#6563de"],
];

const linear = (value) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const srgb = (value) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

export function mixLazerColour(from, to, progress) {
  const a = from.slice(1).match(/../g);
  const b = to.slice(1).match(/../g);
  return `#${a
    .map((channel, index) => {
      const low = linear(parseInt(channel, 16) / 255);
      const high = linear(parseInt(b[index], 16) / 255);
      return Math.round(srgb(low + (high - low) * progress) * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

function sample(stops, value) {
  const point = Math.round(value * 100) / 100;
  const end = stops.findIndex(([position]) => point < position);
  if (end < 0) return stops[stops.length - 1][1];
  if (end === 0) return stops[0][1];
  const [startValue, startColour] = stops[end - 1];
  const [endValue, endColour] = stops[end];
  return mixLazerColour(
    startColour,
    endColour,
    (point - startValue) / (endValue - startValue),
  );
}

export function lazerStarRating(stars) {
  return {
    text: (Math.floor(stars * 100) / 100).toFixed(2),
    background: sample(starColours, stars),
    foreground:
      stars < 6.5
        ? "#000000bf"
        : stars < 9
          ? "#ffd966"
          : sample(starText, stars),
  };
}
