import { defineConfig, devices } from "@playwright/test";
const port = process.env.PLAYWRIGHT_PORT || "3217";
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
  throw new Error("PLAYWRIGHT_PORT must be between 1 and 65535");
const localURL = `http://127.0.0.1:${port}`;
const universePort = String(Number(port) + 1);
const universeURL = `http://127.0.0.1:${universePort}`;
const simulateOutage = process.env.PLAYWRIGHT_DB_OUTAGE === "1";
const chrome = {
  ...devices["Desktop Chrome"],
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH },
};
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: simulateOutage
    ? "**/{portfolio,sourcing,analyst-inbox-ui,evidence-lab,deal-research-brief-ui,source-coverage-ui,editorial-redesign,editorial-workbenches}.spec.ts"
    : undefined,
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
      use: chrome,
    },
    // The real universe is the default when DATA_MODE is unset.
    ...(simulateOutage
      ? []
      : [
          {
            name: "universe",
            testMatch: /universe\.spec\.ts/,
            use: { ...chrome, baseURL: process.env.BASE_URL || universeURL },
          },
        ]),
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : [
        {
          command: `npm run start -w @buyout/web -- --hostname 127.0.0.1 --port ${port}`,
          // The bundled pilot is still available when the health endpoint returns 503.
          url: localURL + (simulateOutage ? "/pilot" : "/api/health"),
          reuseExistingServer: false,
          env: simulateOutage
            ? {
                DATA_MODE: "supabase",
                // Deliberately unreachable local endpoint; never read actual credentials.
                SUPABASE_URL: "http://127.0.0.1:1",
                SUPABASE_ANON_KEY: "test-only",
              }
            : { DATA_MODE: "demo" },
          timeout: 30000,
        },
        ...(simulateOutage
          ? []
          : [
              {
                command: `npm run start -w @buyout/web -- --hostname 127.0.0.1 --port ${universePort}`,
                url: `${universeURL}/api/health`,
                reuseExistingServer: false,
                env: { DATA_MODE: "" },
                timeout: 30000,
              },
            ]),
      ],
});
