import { defineConfig, devices } from "@playwright/test";
const port = process.env.PLAYWRIGHT_PORT || "3217";
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
  throw new Error("PLAYWRIGHT_PORT must be between 1 and 65535");
const localURL = `http://127.0.0.1:${port}`;
const universePort = String(Number(port) + 1);
const universeURL = `http://127.0.0.1:${universePort}`;
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.BASE_URL || localURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: /universe\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // The real universe is the default when DATA_MODE is unset.
      name: "universe",
      testMatch: /universe\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: process.env.BASE_URL || universeURL,
      },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : [
        {
          command: `npm run start -w @buyout/web -- --hostname 127.0.0.1 --port ${port}`,
          url: `${localURL}/api/health`,
          reuseExistingServer: false,
          env: { DATA_MODE: "demo" },
          timeout: 30000,
        },
        {
          command: `npm run start -w @buyout/web -- --hostname 127.0.0.1 --port ${universePort}`,
          url: `${universeURL}/api/health`,
          reuseExistingServer: false,
          env: { DATA_MODE: "" },
          timeout: 30000,
        },
      ],
});
