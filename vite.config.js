import {
  createReadStream,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";
import { defineConfig } from "vite";
import { samples } from "./src/samples.js";

function siteDocs() {
  const markdown = new MarkdownIt({ html: false });
  const documents = new Map(
    ["guide", "guide.en", "changelog", "changelog.en"].map((name) => [
      name,
      fileURLToPath(new URL(`./docs/${name}.md`, import.meta.url)),
    ]),
  );
  return {
    name: "site-docs",
    transformIndexHtml(html) {
      return html.replace(/<!-- doc:([\w.]+) -->/g, (token, name) =>
        documents.has(name)
          ? markdown.render(readFileSync(documents.get(name), "utf8"))
          : token,
      );
    },
    handleHotUpdate({ file, server }) {
      if (![...documents.values()].includes(resolve(file))) return;
      server.ws.send({ type: "full-reload", path: "*" });
      return [];
    },
  };
}

function localSamples() {
  const assets = new Map();
  return {
    name: "local-replay-samples",
    apply: "serve",
    configureServer(server) {
      const locate = (path) => resolve(server.config.root, path);
      const files = [];
      for (const folder of ["tests/Replays", "tests"]) {
        if (!existsSync(locate(folder))) continue;
        for (const name of readdirSync(locate(folder))) {
          if (name.endsWith(".osr")) files.push({ name, folder });
        }
      }
      const sources = samples.map((sample, index) => {
        const file = files.find(({ name }) => name.includes(sample.replayName));
        if (file)
          assets.set(`/replay/${index}`, locate(`${file.folder}/${file.name}`));
        return { ...sample, replay: Boolean(file) };
      });
      for (const sample of samples)
        assets.set(
          `/archive/${sample.setId}`,
          locate(`.local-samples/${sample.setId}.osz`),
        );

      server.middlewares.use("/__local", (request, response, next) => {
        const path = decodeURIComponent(request.url.split("?")[0]);
        if (path === "/manifest") {
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.end(JSON.stringify({ samples: sources }));
          return;
        }
        const file = assets.get(path);
        if (!file || !existsSync(file)) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("Content-Length", statSync(file).size);
        response.setHeader("Content-Type", "application/octet-stream");
        if (request.method === "HEAD") response.end();
        else createReadStream(file).on("error", next).pipe(response);
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [siteDocs(), localSamples()],
  build: {
    target: "es2015",
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: ["index.html", "guide.html"].map((page) =>
        fileURLToPath(new URL(page, import.meta.url)),
      ),
      onLog(level, log, handle) {
        // Mediabunny is loaded only after the export form checks WebCodecs and BigInt.
        if (
          log.code === "TOLERATED_TRANSFORM" &&
          log.id?.includes("/node_modules/mediabunny/") &&
          log.message.includes("Big integer literals")
        )
          return;
        handle(level, log);
      },
    },
  },
});
