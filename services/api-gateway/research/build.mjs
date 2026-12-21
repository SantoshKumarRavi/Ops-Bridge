import { build } from "vite";
import { resolve } from "node:path";
const root = resolve("apps/operations-dashboard");
export const assets = resolve(".demo/research-web");
await build({
  root,
  publicDir: false,
  envDir: false,
  build: {
    outDir: assets,
    emptyOutDir: false,
    rollupOptions: { input: resolve(root, "research.html") },
  },
});
