import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 60000,
  workers: 1,
  use: {
    browserName: "chromium",
    channel: process.env.CI ? undefined : "chrome",
    viewport: { width: 440, height: 950 },
  },
  reporter: "list",
});
