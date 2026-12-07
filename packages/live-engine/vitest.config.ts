import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/__tests__/**/*.spec.ts"],
    // The Socket.IO integration suite opens hundreds of real sockets.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
