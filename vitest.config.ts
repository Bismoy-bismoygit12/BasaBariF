import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The suites share one dev database (and the single email gateway settings row), so run files one at a time.
    fileParallelism: false,
  },
});
