import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: [
      'tests/phase2/**/*.test.{js,jsx}',
      'tests/phase3/**/*.test.{js,jsx}',
      'tests/phase4/**/*.test.{js,jsx}',
      'tests/phase5/**/*.test.{js,jsx}',
      'tests/websocket/**/*.test.{js,jsx}',
      'tests/notification/**/*.test.{js,jsx}',
      'tests/admin/**/*.test.{js,jsx}',
      'tests/hooks/**/*.test.{js,jsx}',
      'tests/landing/**/*.test.{js,jsx}',
      'tests/ux_p0/**/*.test.{js,jsx}',
    ],
    setupFiles: ['./tests/phase2/setup.js'],
    restoreMocks: true,
    pool: 'forks',
    maxWorkers: 1,
    fileParallelism: false,
  },
});
