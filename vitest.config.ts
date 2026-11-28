import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Existing suites use the fictional fixtures; universe tests opt out explicitly.
    env: { DATA_MODE: "demo" },
  },
});
