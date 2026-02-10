import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.spec.ts"],
    globals: true,
    reporters: ["default"],
    coverage: {
      reporter: ["text", "lcov"],
      provider: "v8",
    },
  },
});
