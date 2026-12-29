import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    globals: true,
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: ["**/*.real.test.ts", "node_modules/**", ".next/**"],
  },
  resolve: {
    alias: { "@": __dirname },
  },
});
