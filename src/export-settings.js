import { LocalizedError } from "./i18n.js";
import {
  failureFallTime,
  resultsTransitionTime,
} from "./results-transition.js";

export const formats = {
  avc: { label: "H.264", extension: "mp4", mime: "video/mp4" },
  hevc: { label: "H.265", extension: "mp4", mime: "video/mp4" },
  av1: { label: "AV1", extension: "webm", mime: "video/webm" },
  vp9: { label: "VP9", extension: "webm", mime: "video/webm" },
};

export const presets = {
  fast: { codecs: ["avc", "hevc", "vp9", "av1"], bitsPerPixel: 0.08 },
  balanced: { codecs: ["avc", "hevc", "vp9", "av1"], bitsPerPixel: 0.115 },
  compact: { codecs: ["av1", "hevc", "vp9", "avc"], bitsPerPixel: 0.047 },
  quality: { codecs: ["hevc", "av1", "avc", "vp9"], bitsPerPixel: 0.17 },
};

const dimensions = new Map([
  [480, 854],
  [720, 1280],
  [1080, 1920],
  [1440, 2560],
  [2160, 3840],
]);
const frameRates = new Set([24, 30, 60, 90, 120, 144, 240]);

export function checkEncodingSupport() {
  if (typeof VideoEncoder !== "function" || typeof VideoFrame !== "function")
    throw new LocalizedError("当前浏览器不支持 WebCodecs 视频编码。");
}

export function readVideoSettings(fields, range) {
  const height = Number(fields.height);
  const width = dimensions.get(height);
  const fps = Number(fields.fps);
  const preset = presets[fields.preset];
  if (!width || !frameRates.has(fps) || !preset)
    throw new LocalizedError("请选择分辨率、帧率和编码预设。");
  const start =
    fields.start === "" ? range.begin : Math.round(Number(fields.start) * 1000);
  const end =
    fields.end === "" ? range.end : Math.round(Number(fields.end) * 1000);
  if (!(start >= range.begin && end <= range.end && start < end))
    throw new LocalizedError(
      "请选择回放范围内的起点与终点，且终点需晚于起点。",
    );
  const results = Number(fields.results);
  if (!Number.isFinite(results) || results < 0 || results > 20)
    throw new LocalizedError("片尾结算需在 0–20 秒之间。");
  const bitrate =
    fields.bitrate === ""
      ? Math.min(
          180_000_000,
          Math.max(
            600_000,
            Math.round(width * height * fps * preset.bitsPerPixel),
          ),
        )
      : Math.round(Number(fields.bitrate) * 1_000_000);
  const keyframe = Number(fields.keyframe);
  if (!(bitrate >= 300_000 && bitrate <= 180_000_000))
    throw new LocalizedError("视频码率需在 0.3–180 Mbps 之间。");
  if (!(keyframe >= 0.5 && keyframe <= 10))
    throw new LocalizedError("关键帧间隔需在 0.5–10 秒之间。");
  const codecs = fields.codec === "auto" ? preset.codecs : [fields.codec];
  const originalSpeed = fields.originalSpeed === "on";
  const rate = originalSpeed ? 1 : range.rate;
  const gameplayFrames = Math.max(
    1,
    Math.ceil(((end - start) * fps) / (1000 * rate) - 1e-8),
  );
  const resultFrames = Math.round(results * fps);
  const failureFrames =
    end === range.failureTime ? Math.ceil((failureFallTime * fps) / 1000) : 0;
  const transitionFrames = resultFrames
    ? Math.ceil((resultsTransitionTime * fps) / 1000)
    : 0;
  const totalFrames =
    gameplayFrames + failureFrames + transitionFrames + resultFrames;
  return {
    width,
    height,
    fps,
    codecs,
    bitrate,
    keyframe,
    start,
    end,
    rate,
    originalSpeed,
    fullFlashlightView: fields.fullFlashlightView === "on",
    totalFrames,
    gameplayFrames,
    failureFrames,
    resultFrames,
    audio: fields.audio === "on",
    sounds: fields.sounds === "on",
    hud: fields.hud === "on",
    bitrateMode: fields.bitrateMode === "constant" ? "constant" : "variable",
  };
}

export function videoFrameTime(settings, frame) {
  return Math.min(
    settings.end,
    settings.start + (1000 * frame * settings.rate) / settings.fps,
  );
}
