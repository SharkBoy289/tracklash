import { defineConfig } from "@playwright/test";

const port = 3199;
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  webServer: { command: "pnpm start", url: `http://127.0.0.1:${port}/healthz`, env: { PORT: String(port), SPOTIFY: "fake" }, reuseExistingServer: false },
});
