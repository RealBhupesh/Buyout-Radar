import { defineConfig } from "@playwright/test";
import standard from "./playwright.config";

// Local-only, isolated from any production URL or running server.
if (process.env.BASE_URL)
  throw new Error("The deal-brief release proof requires a local fixture.");
const port = process.env.PLAYWRIGHT_PORT || "3301";
if (!/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
  throw new Error("Use an unprivileged local PLAYWRIGHT_PORT.");
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  ...standard,
  testDir: "./tests/acceptance",
  testMatch: "deal-brief-release.spec.ts",
  outputDir: "./test-results/deal-brief-release",
  use: { ...standard.use, baseURL: origin, serviceWorkers: "block" },
  webServer: {
    command: `npm run start -w @buyout/web -- --hostname 127.0.0.1 --port ${port}`,
    url: origin + "/pilot",
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      DATA_MODE: "supabase",
      SUPABASE_URL: "http://127.0.0.1:1",
      SUPABASE_ANON_KEY: "fixture-only",
      SUPABASE_SERVICE_ROLE_KEY: "",
      GROQ_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
