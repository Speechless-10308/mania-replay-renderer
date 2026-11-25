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
import { ReplayRenderer } from "./renderer.js";
import { createVideoOverlay } from "./video-overlay.js";
import { formats, videoFrameTime } from "./export-settings.js";

const audioRate = 48000;
const audioBitrate = 160000;
const hardware = "prefer-hardware";
const probeWidth = 1280;
const probeHeight = 720;

export async function chooseEncoder(settings, audioAvailable) {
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
    if (settings.audio && audioAvailable) {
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
  throw new Error(
    audioUnsupported
      ? "当前浏览器找不到与所选容器兼容的音频编码器。可以换编码格式或关闭音乐。"
      : "当前浏览器没有可用的硬件视频编码格式。",
  );
}

function abortError() {
  return new DOMException("已取消导出。", "AbortError");
}

async function addSoundtrack(source, blob, settings, check) {
  const context = new OfflineAudioContext(2, 1, audioRate);
  const track = await context.decodeAudioData(await blob.arrayBuffer());
  check();
  const channels = [
    track.getChannelData(0),
    track.getChannelData(Math.min(1, track.numberOfChannels - 1)),
  ];
  const origin = (settings.start * audioRate) / 1000;
  const samples = Math.ceil(
    (settings.gameplayFrames * audioRate) / settings.fps,
  );
  for (let start = 0; start < samples; start += audioRate) {
    check();
    const count = Math.min(audioRate, samples - start);
    const buffer = context.createBuffer(2, count, audioRate);
    for (const [channel, input] of channels.entries()) {
      const target = buffer.getChannelData(channel);
      const first = origin + start * settings.rate;
      if (settings.rate === 1 && Number.isInteger(first)) {
        const from = Math.max(0, first);
        const to = Math.min(input.length, first + count);
        if (to > from) target.set(input.subarray(from, to), from - first);
      } else {
        for (let i = 0; i < count; i++) {
          const position = first + i * settings.rate;
          const left = Math.floor(position);
          if (left < 0 || left >= input.length) continue;
          const right = Math.min(left + 1, input.length - 1);
          target[i] =
            input[left] + (input[right] - input[left]) * (position - left);
        }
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
  { signal, onProgress, file },
) {
  const { codec, format, audioCodec } = plan;
  const canvas = document.createElement("canvas");
  canvas.width = settings.width;
  canvas.height = settings.height;
  let surface;
  let output;
  let fileStream;
  let pendingCancel;
  let audioWork;
  let failure;
  const check = () => {
    if (signal.aborted) throw abortError();
    if (failure) throw failure;
    if (surface?.lost || surface?.gl?.isContextLost())
      throw new Error(surface.lost || "WebGL 上下文已丢失。");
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
    const renderer = new ReplayRenderer(canvas, { gpuOnly: true });
    surface = renderer.surface;
    if (
      surface.gl &&
      (surface.gl.drawingBufferWidth !== canvas.width ||
        surface.gl.drawingBufferHeight !== canvas.height)
    ) {
      throw new Error("WebGL 无法按所选分辨率分配绘图缓冲区。");
    }
    renderer.scrollSpeed = snapshot.scrollSpeed;
    renderer.set(snapshot.model, snapshot.model.assets);
    await document.fonts?.ready;
    check();
    const overlay = createVideoOverlay(renderer, snapshot, settings);
    check();
    if (file) fileStream = await file.createWritable();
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
      audioWork = addSoundtrack(
        audio,
        snapshot.model.audio,
        settings,
        check,
      ).catch((error) => {
        failure = error;
        void cancelOutput();
      });
    let lastYield = performance.now();
    for (let frame = 0; frame < settings.totalFrames; frame++) {
      check();
      if (frame < settings.gameplayFrames) {
        const time = videoFrameTime(settings, frame);
        renderer.render(
          time,
          snapshot.model.simulation.at(time),
          settings.hud ? overlay.gameplay : null,
        );
      } else {
        overlay.results();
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
        `硬件编码器输出了 ${packets} 帧，预期 ${settings.totalFrames} 帧。`,
      );
    if (fileStream) await fileStream.close();
    return file ? null : new Blob([target.buffer], { type: format.mime });
  } catch (error) {
    await cancelOutput();
    if (fileStream) await fileStream.abort().catch(() => {});
    if (signal.aborted) throw abortError();
    throw failure || error;
  } finally {
    signal.removeEventListener("abort", cancelOutput);
    await audioWork;
    surface?.dispose();
  }
}
