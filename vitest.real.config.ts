import { defineConfig } from "vitest/config";

// Runs ONLY *.real.test.ts — tests that hit the live Anthropic API.
// Separate from the default suite so normal `npm test` never spends tokens.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["**/*.real.test.ts"],
    testTimeout: 60000,
  },
  resolve: {
    alias: { "@": __dirname },
  },
});
