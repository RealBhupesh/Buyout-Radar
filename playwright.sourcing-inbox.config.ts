import { defineConfig } from "@playwright/test";
import standard from "./playwright.config";

// Opt-in release suite. Never point storage isolation tests at a deployment.
if (process.env.BASE_URL)
  throw new Error("The sourcing inbox release suite requires a local fixture.");
const port = process.env.PLAYWRIGHT_PORT || "3295";
if (!/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
  throw new Error("Choose an unprivileged local PLAYWRIGHT_PORT.");
const origin = `http://127.0.0.1:${port}`;
const outage = process.env.PLAYWRIGHT_DB_OUTAGE === "1";

export default defineConfig({
  ...standard,
  testDir: "./tests/acceptance",
  testMatch: "sourcing-inbox.spec.ts",
  outputDir: "./test-results/sourcing-inbox",
  use: { ...standard.use, baseURL: origin, serviceWorkers: "block" },
  webServer: {
    command: `npm run start -w @buyout/web -- --hostname 127.0.0.1 --port ${port}`,
    // A running app can still truthfully report unavailable screening data.
    url: origin + "/pilot",
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      DATA_MODE: outage ? "supabase" : "demo",
      SUPABASE_URL: outage ? "http://127.0.0.1:1" : "",
      SUPABASE_ANON_KEY: outage ? "test-only" : "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      GROQ_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
