import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readBeatmapArchive } from "../src/beatmap.js";
import { samples } from "../src/samples.js";

const directory = new URL("../.local-samples/", import.meta.url);
await mkdir(directory, { recursive: true });
await Promise.all(
  samples.map(async (sample) => {
    const destination = new URL(`${sample.setId}.osz`, directory);
    try {
      const bytes = await readFile(destination);
      readBeatmapArchive(bytes, sample.hash);
      console.log(`${sample.title} · cached`);
      return;
    } catch {
      // Retry missing and incompatible cached archives.
    }
    const urls = [
      `https://mirror.lisek.cc/d/${sample.setId}`,
      `https://osu.direct/api/d/${sample.setId}`,
      `https://dl.sayobot.cn/beatmaps/download/novideo/${sample.setId}`,
    ];
    for (const url of urls) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(75000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        readBeatmapArchive(bytes, sample.hash);
        await writeFile(destination, bytes);
        console.log(`${sample.title} · downloaded and verified`);
        return;
      } catch (error) {
        console.warn(`${new URL(url).hostname} · ${error.message}`);
      }
    }
    process.exitCode = 1;
    console.error(
      `${sample.title} · archive unavailable; import the matching .osz in the page.`,
    );
  }),
);
