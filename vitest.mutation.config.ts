import { defineConfig } from "vitest/config";

// The mutation run (stryker.config.json): only the domain's own tests, which need no database,
// so Stryker's first full run stays inside its time limit on a small CI machine.
export default defineConfig({
  test: {
    name: "domain",
    environment: "node",
    include: ["src/domain/**/*.test.ts"],
    // All its chats would be read again for every mutant; the tests beside it hold the same rules one by one.
    exclude: ["src/domain/turn/ringing.test.ts"],
    // The same time as in vitest.config.ts: the run is slower with every mutant in the code.
    testTimeout: 20_000,
    env: { APP_ENV: "test", MUTATION: "on" },
  },
});
