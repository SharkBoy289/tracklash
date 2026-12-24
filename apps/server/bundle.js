import { build } from "esbuild";

/** One file for the server image, so it needs no node_modules. Sits as deep as src/, because main.ts finds the web app from there. */
await build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  legalComments: "linked",
  // Fastify and Socket.IO still use require().
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  // Optional speed-ups for WebSockets that aren't installed.
  external: ["bufferutil", "utf-8-validate"],
});
