import { LocalizedError } from "./i18n.js";
import { MAX_BEATMAP_PACKAGE, readBeatmapArchive } from "./beatmap.js";
import { parseFrames, readReplay } from "./format.js";
import { readLazerScoreInfo } from "./lazer-score.js";
import { samples } from "./samples.js";
import decoderUrl from "lzma/src/lzma-d.js?url";

const CACHE = "mania-replay-archives-v1";
const layoutMods = (1 << 21) | (1 << 25) | (7 << 26) | (1 << 24) | (31 << 15);

export async function loadReplay(buffer) {
  const replay = readReplay(new Uint8Array(buffer));
  if (replay.client === "stable" && replay.mods & layoutMods)
    throw new LocalizedError(
      "当前版本支持原版键位和 Mirror，暂不支持改变键位或随机排列的模组。",
    );
  const [source, scoreInfo] = await Promise.all([
    decompressReplay(replay.compressed, 64 * 1024 * 1024),
    replay.compressedScoreInfo &&
      decompressReplay(replay.compressedScoreInfo, 1024 * 1024),
  ]);
  if (scoreInfo)
    Object.assign(replay, readLazerScoreInfo(scoreInfo, replay.counts));
  return { ...replay, ...parseFrames(source, replay.client) };
}

function decompressReplay(compressed, limit) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(decoderUrl);
    const finish = (settle, result) => {
      clearTimeout(timeout);
      worker.terminate();
      settle(result);
    };
    const timeout = setTimeout(
      () => finish(reject, new LocalizedError("回放解压超时。")),
      12000,
    );
    worker.onmessage = ({ data }) => {
      if (data.action !== 2) return;
      if (typeof data.result === "string" && data.result.length <= limit)
        finish(resolve, data.result);
      else
        finish(
          reject,
          data.error
            ? new LocalizedError("LZMA 解压失败：{error}", {
                error: data.error,
              })
            : new LocalizedError("回放帧数据不是文本。"),
        );
    };
    worker.onerror = (event) =>
      finish(
        reject,
        event.message
          ? new Error(event.message)
          : new LocalizedError("浏览器无法启动回放解压线程。"),
      );
    worker.postMessage({ action: 2, cbn: 1, data: compressed });
  });
}

function timedSignal(parent, timeout) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (parent.aborted) abort();
  else parent.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeout);
  return {
    signal: controller.signal,
    stop: () => {
      clearTimeout(timer);
      parent.removeEventListener("abort", abort);
    },
  };
}

async function tryFetch(url, parent, read, timeout = 12000) {
  const deadline = timedSignal(parent, timeout);
  try {
    const response = await fetch(url, { signal: deadline.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await read(response);
  } finally {
    deadline.stop();
  }
}

async function readArchive(response, hash) {
  if (
    Number(response.headers.get("content-length")) > MAX_BEATMAP_PACKAGE ||
    (response.headers.get("content-type") || "").includes("text/html")
  ) {
    throw new LocalizedError("在线地址未返回可读取的谱面包。");
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_BEATMAP_PACKAGE)
    throw new LocalizedError("谱面包超过 256 MiB。");
  return { buffer, data: readBeatmapArchive(new Uint8Array(buffer), hash) };
}

async function resolveSet(hash, signal) {
  const preset = samples.find((sample) => sample.hash === hash);
  if (preset) return preset.setId;
  const lookups = [
    [`https://osu.direct/api/md5/${hash}`, (data) => data.ParentSetID],
    [
      `https://mirror.hinamizawa.ai/v3/osu/beatmaps/md5/${hash}`,
      (data) => {
        const map = data.data || data;
        return map.beatmapset_id || (map.beatmapset && map.beatmapset.id);
      },
    ],
    [
      `https://osu.sayobot.cn/beatmapinfo?0=${hash}`,
      (data) => data.data && data.data.sid,
    ],
  ];
  return firstAvailable(
    lookups.map(([url, parse]) => async () => {
      const data = await tryFetch(
        url,
        signal,
        (response) => response.json(),
        8500,
      );
      const id = Number(parse(data));
      if (!Number.isSafeInteger(id) || id <= 0)
        throw new LocalizedError("没有找到谱面集。");
      return id;
    }),
  );
}

function firstAvailable(attempts) {
  // Promise.any semantics without requiring an ES2021 runtime.
  return new Promise((resolve, reject) => {
    let pending = attempts.length;
    attempts.forEach((attempt) =>
      attempt().then(resolve, () => {
        if (--pending === 0)
          reject(
            new LocalizedError(
              "无法在线取得与回放匹配的谱面。可导入谱面包或原谱文件夹。",
            ),
          );
      }),
    );
  });
}

export async function acquireBeatmap(hash, signal, local, suppliedSet) {
  const cacheKey = new URL(`./cached-beatmaps/${hash}.osz`, location.href).href;
  const cache = globalThis.caches
    ? await caches.open(CACHE).catch(() => null)
    : null;
  const cached = cache && (await cache.match(cacheKey).catch(() => null));
  if (cached) {
    try {
      return (await readArchive(cached, hash)).data;
    } catch {
      await cache.delete(cacheKey).catch(() => {});
    }
  }
  const setId = suppliedSet || (await resolveSet(hash, signal));
  if (local) {
    try {
      return (
        await tryFetch(`./__local/archive/${setId}`, signal, (response) =>
          readArchive(response, hash),
        )
      ).data;
    } catch {
      if (signal.aborted) throw new LocalizedError("谱面加载已取消。");
    }
  }
  const requests = new AbortController();
  const cancel = () => requests.abort();
  if (signal.aborted) cancel();
  else signal.addEventListener("abort", cancel, { once: true });
  try {
    const urls = [
      `https://dl.sayobot.cn/beatmaps/download/novideo/${setId}`,
      `https://osu.direct/api/d/${setId}`,
    ];
    const { data, buffer } = await firstAvailable(
      urls.map(
        (url) => () =>
          tryFetch(
            url,
            requests.signal,
            (response) => readArchive(response, hash),
            45000,
          ),
      ),
    );
    if (cache) void cache.put(cacheKey, new Response(buffer)).catch(() => {});
    return data;
  } finally {
    cancel();
    signal.removeEventListener("abort", cancel);
  }
}

export async function acquireAutoplayMedia({ hash, map }, signal, local) {
  const deadline = timedSignal(signal, 6000);
  const id = Number(map.metadata.BeatmapSetID);
  const setId = Number.isSafeInteger(id) && id > 0 ? id : undefined;
  try {
    return await acquireBeatmap(hash, deadline.signal, local, setId);
  } catch {
    return null;
  } finally {
    deadline.stop();
  }
}
