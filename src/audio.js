const mimeTypes = {
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  opus: "audio/ogg",
  wav: "audio/wav",
};

export function pcmWave(audio) {
  const channels = Array.from({ length: audio.numberOfChannels }, (_, index) =>
    audio.getChannelData(index),
  );
  const frameSize = 2 * channels.length;
  const dataSize = frameSize * audio.length;
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646); // RIFF
  header.setUint32(4, 36 + dataSize, true);
  header.setUint32(8, 0x57415645); // WAVE
  header.setUint32(12, 0x666d7420); // fmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, channels.length, true);
  header.setUint32(24, audio.sampleRate, true);
  header.setUint32(28, audio.sampleRate * frameSize, true);
  header.setUint16(32, frameSize, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461); // data
  header.setUint32(40, dataSize, true);
  const parts = [header];
  const chunkFrames = 65536;
  for (let start = 0; start < audio.length; start += chunkFrames) {
    const count = Math.min(chunkFrames, audio.length - start);
    const chunk = new DataView(new ArrayBuffer(count * frameSize));
    let offset = 0;
    for (let frame = start; frame < start + count; frame++) {
      for (const channel of channels) {
        const sample = Math.max(-1, Math.min(1, channel[frame]));
        chunk.setInt16(
          offset,
          Math.round(sample * (sample < 0 ? 32768 : 32767)),
          true,
        );
        offset += 2;
      }
    }
    parts.push(chunk);
  }
  return new Blob(parts, { type: "audio/wav" });
}

export async function prepareBeatmapAudio(bytes, filename) {
  if (!bytes) return null;
  const extension = filename.split(".").pop().toLowerCase();
  const original = new Blob([bytes], { type: mimeTypes[extension] || "" });
  // Sequential MP3 decoding avoids the compressed seek table's timestamp
  // errors while retaining the media element's pitch-preserving playback.
  if (extension === "mp3" && typeof OfflineAudioContext === "function") {
    try {
      const decoder = new OfflineAudioContext(1, 1, 44100);
      return pcmWave(
        await decoder.decodeAudioData(await original.arrayBuffer()),
      );
    } catch {
      return original;
    }
  }
  return original;
}
