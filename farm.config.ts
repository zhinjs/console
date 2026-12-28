import type { IncomingMessage } from "node:http";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@farmfe/core";
import farmPostcss from "@farmfe/js-plugin-postcss";
import react from "@farmfe/plugin-react";
import directImports from "./scripts/farm-direct-imports.mjs";
const siteRoot = path.dirname(fileURLToPath(import.meta.url));
const consoleApiTarget = process.env.VITE_DEV_API ?? "http://127.0.0.1:8086";

function forwardDevHostToApi(
  proxyReq: { setHeader: (n: string, v: string) => void },
  req: IncomingMessage,
) {
  const host = req.headers.host;
  if (host) proxyReq.setHeader("x-forwarded-host", host);
  const raw = req.headers["x-forwarded-proto"];
  const first = Array.isArray(raw) ? raw[0] : typeof raw === "string" ? raw.split(",")[0]?.trim() : "";
  proxyReq.setHeader("x-forwarded-proto", first === "https" ? "https" : "http");
}

const consoleApiProxy = {
  target: consoleApiTarget,
  changeOrigin: true,
  onProxyReq(
    proxyReq: { setHeader: (n: string, v: string) => void },
    req: IncomingMessage,
  ) {
    forwardDevHostToApi(proxyReq, req);
  },
} as const;

const consoleDevProxy = {
  "/entries": consoleApiProxy,
  "/@dev": consoleApiProxy,
  "/@assets": consoleApiProxy,
  "/assets/client": consoleApiProxy,
  "/esm": consoleApiProxy,
  "/console/api": consoleApiProxy,
  "/api": consoleApiProxy,
  "/pub": consoleApiProxy,
  "/zhin": consoleApiProxy,
} as const;

const pagesBase = (process.env.CONSOLE_PAGES_BASE ?? "").replace(/\/$/, "");
const assetPublicPath = pagesBase ? `${pagesBase}/` : "/";

const buildEnv = {
  "import.meta.env.VITE_CONSOLE_SHELL_PATH": JSON.stringify(
    process.env.VITE_CONSOLE_SHELL_PATH ?? "",
  ),
};

export default defineConfig({
  root: path.join(siteRoot, "client"),
  plugins: [directImports(), react({ runtime: "automatic" }), farmPostcss()],
  compilation: {
    presetEnv: false,
    lazyCompilation: false,
    // Cache lives in node_modules/.farm. It was once switched off because a local tool's
    // .codegraph/daemon.sock made the module cache panic; that directory is git-ignored now and
    // builds (cold and warm) and `farm start` pass with the socket present.
    persistentCache: true,
    define: buildEnv,
    runtime: { plugins: [path.join(siteRoot, "scripts/farm-runtime-dynamic-import.mjs")] },
    partialBundling: {
      // Every page uses its own handful of these. One file each keeps 首页 from asking for a hundred small
      // ones. (`enforceTargetConcurrentRequests` merges style sheets out of order and breaks the layout.)
      enforceResources: [
        { name: "lucide-react", test: ["[\\\\/]lucide-react[\\\\/]"] },
        { name: "radix-ui", test: ["[\\\\/](?:@radix-ui|radix-ui|@floating-ui)[\\\\/]"] },
        { name: "console-ui", test: ["@zhin.js/ui/.+\\.js"] },
      ],
    },
    input: { index: "./index.html" },
    output: {
      path: path.join(siteRoot, "dist"),
      publicPath: assetPublicPath,
    },
    resolve: {
      dedupe: ["lucide-react"],
      // npm 发布的 @zhin.js/* 包不含 src/，exports 的 development 条件会指到不存在的文件
      conditions: ["module", "import", "browser", "default"],
      alias: {
        "@console": path.join(siteRoot, "console-ui/src"),
        react: path.resolve(siteRoot, "node_modules/react"),
        "react-dom": path.resolve(siteRoot, "node_modules/react-dom"),
        "react-router-dom": path.resolve(siteRoot, "node_modules/react-router-dom"),
        "react-refresh": path.resolve(siteRoot, "node_modules/react-refresh"),
        "lucide-react": path.resolve(siteRoot, "node_modules/lucide-react"),
        "radix-ui": path.resolve(siteRoot, "node_modules/radix-ui"),
        "class-variance-authority": path.resolve(siteRoot, "node_modules/class-variance-authority"),
        clsx: path.resolve(siteRoot, "node_modules/clsx"),
        "tailwind-merge": path.resolve(siteRoot, "node_modules/tailwind-merge"),
        yaml: path.resolve(siteRoot, "node_modules/yaml"),
        // @zhin.js/ai 的 agent-stream 子路径（SDK 依赖链里可能出现）； npm 发布的 @zhin.js/ai 不含 src/，其 exports development 条件悬空；
        // dev 模式 farm 强制 development 条件，子路径解析必挂，这里指到 lib 产物
        "@zhin.js/ai/agent-stream": path.resolve(
          siteRoot, "node_modules/@zhin.js/ai/lib/agent-stream.js",
        ),
        "@zhin.js/ai/agent-stream-consumer": path.resolve(
          siteRoot, "node_modules/@zhin.js/ai/lib/agent-stream-consumer.js",
        ),
      },
    },
  },
  server: {
    spa: true,
    proxy: consoleDevProxy,
  },
});
