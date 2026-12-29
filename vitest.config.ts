import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["**/*.real.test.ts", "node_modules/**", ".next/**"],
  },
  resolve: {
    alias: { "@": __dirname },
  },
});
