import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: [
      'tests/unit/**/*.test.{js,jsx}',
      'tests/component/**/*.test.{js,jsx}',
      'tests/integration/**/*.test.{js,jsx}',
    ],
    setupFiles: ['./tests/config/setup.js'],
    restoreMocks: true,
    pool: 'forks',
    maxWorkers: 1,
    fileParallelism: false,
  },
});
