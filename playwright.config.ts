import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 60000,
  workers: 1,
  use: {
    browserName: "chromium",
    channel: process.env.CI ? undefined : "chrome",
    // Chromium's test default hides scrollbars even when the app styles them.
    launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
    viewport: { width: 520, height: 650 },
  },
  reporter: "list",
});
