import { LocalizedError, t } from "./i18n.js";
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";
import { HEIGHT, ReplayRenderer, WIDTH } from "./renderer.js";
import { NIGHTCORE } from "./format.js";
import {
  failureAudio,
  failureFallTime,
  resultsRevealTime,
  resultsTransitionOpacity,
} from "./results-transition.js";
import { createVideoOverlay } from "./video-overlay.js";
import { formats, videoFrameTime } from "./export-settings.js";
import { stretchMusic } from "./time-stretch.js";

const audioRate = 48000;
const audioBitrate = 160000;
const hardware = "prefer-hardware";
const probeWidth = 1280;
const probeHeight = 720;

export async function chooseEncoder(settings, audioAvailable, soundsAvailable) {
  // Probe codec availability at a baseline size. The export resolution and
  // frame rate are intentionally excluded so a conservative driver profile
  // cannot block a configuration the encoder can actually handle.
  const probe = {
    width: probeWidth,
    height: probeHeight,
    hardwareAcceleration: hardware,
  };
  let audioUnsupported = false;
  for (const codec of settings.codecs) {
    const format = formats[codec];
    if (!format || !(await canEncodeVideo(codec, probe))) continue;
    let audioCodec = null;
    if (
      (settings.audio && audioAvailable) ||
      (settings.sounds && soundsAvailable)
    ) {
      const candidates =
        format.extension === "mp4" ? ["aac", "opus"] : ["opus"];
      for (const candidate of candidates) {
        if (
          await canEncodeAudio(candidate, {
            numberOfChannels: 2,
            sampleRate: audioRate,
            bitrate: audioBitrate,
          })
        ) {
          audioCodec = candidate;
          break;
        }
      }
      if (!audioCodec) {
        audioUnsupported = true;
        continue;
      }
    }
    return { codec, format, audioCodec };
  }
  throw new LocalizedError(
    audioUnsupported
      ? "当前浏览器找不到与所选容器兼容的音频编码器。可以换编码格式或关闭音乐。"
      : "当前浏览器没有可用的硬件视频编码格式。",
  );
}

function abortError() {
  return new DOMException(t("已取消导出。"), "AbortError");
}

function interpolate(input, position) {
  const left = Math.floor(position);
  if (left < 0 || left >= input.length) return 0;
  const right = Math.min(left + 1, input.length - 1);
  return input[left] + (input[right] - input[left]) * (position - left);
}

async function addSoundtrack(source, snapshot, settings, check) {
  const context = new OfflineAudioContext(2, 1, audioRate);
  const { model } = snapshot;
  const track =
    settings.audio && model.audio
      ? await context.decodeAudioData(await model.audio.arrayBuffer())
      : null;
  check();
  const channels = track
    ? [
        track.getChannelData(0),
        track.getChannelData(Math.min(1, track.numberOfChannels - 1)),
      ]
    : [];
  const origin = (settings.start * audioRate) / 1000;
  const stretch =
    track && settings.rate !== 1 && !(model.replay.mods & NIGHTCORE)
      ? stretchMusic(channels, origin, settings.rate)
      : null;
  const gameplaySamples = Math.ceil(
    (settings.gameplayFrames * audioRate) / settings.fps,
  );
  const failureSample = settings.failureFrames
    ? ((settings.end - settings.start) * audioRate) / (1000 * settings.rate)
    : Infinity;
  const fullSamples = Math.ceil(
    (settings.totalFrames * audioRate) / settings.fps,
  );
  const revealFrame =
    settings.gameplayFrames +
    (settings.failureFrames || 0) +
    Math.ceil((resultsRevealTime * settings.fps) / 1000);
  const revealSample = Math.ceil((revealFrame * audioRate) / settings.fps);
  const effects = [];
  if (settings.sounds && model.sounds) {
    for (const event of model.sounds.events) {
      if (event.time >= settings.end) break;
      const first = Math.round(
        ((event.time - settings.start) * audioRate) / (1000 * settings.rate),
      );
      const last = Math.min(
        gameplaySamples,
        Math.ceil(failureSample),
        first + event.buffer.length,
      );
      if (last > 0 && first < last) effects.push({ ...event, first, last });
    }
    if (
      fullSamples > revealSample &&
      model.simulation.failureTime == null &&
      model.sounds.applause
    ) {
      const buffer = model.sounds.applause;
      effects.push({
        buffer,
        gain: 1,
        first: revealSample,
        last: Math.min(fullSamples, revealSample + buffer.length),
      });
    }
  }
  const samples = Math.max(
    track ? fullSamples : gameplaySamples,
    effects[effects.length - 1]?.last || 0,
  );
  const masterGain = snapshot.soundVolume ?? 0.6;
  const musicGain = snapshot.musicVolume ?? 1;
  let cursor = 0;
  let playing = [];
  for (let start = 0; start < samples; start += audioRate) {
    check();
    const count = Math.min(audioRate, samples - start);
    const buffer = context.createBuffer(2, count, audioRate);
    const normalCount = Math.max(
      0,
      Math.min(count, Math.ceil(failureSample) - start),
    );
    if (stretch)
      stretch(
        [buffer.getChannelData(0), buffer.getChannelData(1)],
        normalCount,
      );
    for (const [channel, input] of channels.entries()) {
      const target = buffer.getChannelData(channel);
      const first = origin + start * settings.rate;
      if (!stretch && settings.rate === 1 && Number.isInteger(first)) {
        const from = Math.max(0, first);
        const to = Math.min(input.length, first + normalCount);
        if (to > from) target.set(input.subarray(from, to), from - first);
      } else if (!stretch) {
        for (let i = 0; i < normalCount; i++)
          target[i] = interpolate(input, first + i * settings.rate);
      }
      for (let i = normalCount; i < count; i++) {
        const elapsed = ((start + i - failureSample) * 1000) / audioRate;
        if (elapsed >= failureFallTime) break;
        const { offset, gain } = failureAudio(elapsed, settings.rate);
        const position = ((settings.end + offset) * audioRate) / 1000;
        target[i] = interpolate(input, position) * gain;
      }
      if (musicGain !== 1)
        for (let i = 0; i < count; i++) target[i] *= musicGain;
    }
    playing = playing.filter((event) => event.last > start);
    while (effects[cursor]?.first < start + count) {
      playing.push(effects[cursor++]);
    }
    for (const effect of playing) {
      const from = Math.max(start, effect.first);
      const to = Math.min(start + count, effect.last);
      const gain = effect.gain * masterGain;
      for (let channel = 0; channel < 2; channel++) {
        const input = effect.buffer.getChannelData(
          Math.min(channel, effect.buffer.numberOfChannels - 1),
        );
        const target = buffer.getChannelData(channel);
        for (let i = from; i < to; i++)
          target[i - start] += input[i - effect.first] * gain;
      }
    }
    await source.add(buffer);
  }
  source.close();
}

const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));

export async function exportReplay(
  snapshot,
  settings,
  plan,
  { signal, onProgress, fileStream },
) {
  const { codec, format, audioCodec } = plan;
  const canvas = document.createElement("canvas");
  canvas.width = settings.width;
  canvas.height = settings.height;
  let surface;
  let renderer;
  let output;
  let pendingCancel;
  let audioWork;
  let failure;
  const check = () => {
    if (signal.aborted) throw abortError();
    if (failure) throw failure;
    if (surface?.lost || surface?.gl?.isContextLost())
      throw new Error(surface.lost || t("WebGL 上下文已丢失。"));
  };
  const cancelOutput = () => {
    if (output && output.state !== "finalized" && !pendingCancel)
      pendingCancel = output.cancel().catch(() => {});
    return pendingCancel;
  };
  signal.addEventListener("abort", cancelOutput, { once: true });
  let packets = 0;
  try {
    check();
    renderer = new ReplayRenderer(canvas, { gpuOnly: true });
    surface = renderer.surface;
    if (
      surface.gl &&
      (surface.gl.drawingBufferWidth !== canvas.width ||
        surface.gl.drawingBufferHeight !== canvas.height)
    ) {
      throw new LocalizedError("WebGL 无法按所选分辨率分配绘图缓冲区。");
    }
    renderer.scrollSpeed = snapshot.scrollSpeed;
    renderer.fullFlashlightView = settings.fullFlashlightView;
    renderer.setScrollDirection(snapshot.scrollDirection);
    renderer.set(snapshot.model, snapshot.model.assets);
    await document.fonts?.ready;
    check();
    const overlay = createVideoOverlay(renderer, snapshot, settings);
    check();
    // The muxer closes its target on both success and cancellation.
    // Commit the user's file only after finalization and frame-count validation.
    const target = fileStream
      ? new StreamTarget(
          new WritableStream({
            write: (chunk) => fileStream.write(chunk),
          }),
          { chunked: true },
        )
      : new BufferTarget();
    output = new Output({
      target,
      format:
        format.extension === "mp4"
          ? new Mp4OutputFormat({ fastStart: fileStream ? false : "in-memory" })
          : new WebMOutputFormat(),
    });
    const video = new CanvasSource(canvas, {
      codec,
      bitrate: settings.bitrate,
      bitrateMode: settings.bitrateMode,
      keyFrameInterval: settings.keyframe,
      hardwareAcceleration: hardware,
      latencyMode: "quality",
      // The hardware encoder can exceed the driver's advertised profile
      // framerate (e.g. 144/240 fps at 1080p); do not pass the probe hint.
      onEncoderConfig: (config) => {
        delete config.framerate;
      },
      onEncodedPacket: () => {
        packets++;
      },
    });
    output.addVideoTrack(video, { frameRate: settings.fps });
    const audio = audioCodec
      ? new AudioBufferSource({ codec: audioCodec, bitrate: audioBitrate })
      : null;
    if (audio) output.addAudioTrack(audio);
    check();
    await output.start();
    if (audio)
      audioWork = addSoundtrack(audio, snapshot, settings, check).catch(
        (error) => {
          failure = error;
          void cancelOutput();
        },
      );
    let lastYield = performance.now();
    for (let frame = 0; frame < settings.totalFrames; frame++) {
      check();
      const afterGameplay = frame - settings.gameplayFrames;
      const fall =
        settings.failureFrames && afterGameplay >= 0
          ? (afterGameplay * 1000) / settings.fps
          : null;
      const elapsed =
        ((afterGameplay - (settings.failureFrames || 0)) * 1000) / settings.fps;
      const black = resultsTransitionOpacity(elapsed);
      if (elapsed < resultsRevealTime) {
        const time = videoFrameTime(settings, frame);
        const pending = renderer.bottomAnimation?.prepare(time);
        if (pending) await pending;
        check();
        renderer.render(
          time,
          snapshot.model.simulation.at(time),
          black > 0
            ? (time, state) => {
                if (settings.hud) overlay.gameplay(time, state);
                renderer.rect(0, 0, WIDTH, HEIGHT, "#000", black);
              }
            : settings.hud
              ? overlay.gameplay
              : null,
          fall,
        );
      } else {
        overlay.results(black);
      }
      await video.add(frame / settings.fps, 1 / settings.fps);
      if (performance.now() - lastYield >= 16) {
        onProgress(frame + 1);
        await yieldToUi();
        lastYield = performance.now();
      }
    }
    video.close();
    onProgress(settings.totalFrames);
    await audioWork;
    check();
    await output.finalize();
    check();
    if (packets !== settings.totalFrames)
      throw new Error(
        t("硬件编码器输出了 {actual} 帧，预期 {expected} 帧。", {
          actual: packets,
          expected: settings.totalFrames,
        }),
      );
    if (fileStream) await fileStream.close();
    return fileStream ? null : new Blob([target.buffer], { type: format.mime });
  } catch (error) {
    await cancelOutput();
    if (fileStream) await fileStream.abort().catch(() => {});
    if (signal.aborted) throw abortError();
    throw failure || error;
  } finally {
    signal.removeEventListener("abort", cancelOutput);
    await audioWork;
    renderer?.bottomAnimation?.dispose();
    surface?.dispose();
  }
}
