import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    restoreMocks: true,
    pool: 'forks',
    maxWorkers: 4,
    fileParallelism: true,
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.js'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'component',
          environment: 'jsdom',
          include: [
            'tests/unit/**/*.test.jsx',
            'tests/component/**/*.test.{js,jsx}',
          ],
          setupFiles: ['./tests/config/setup.js'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'jsdom',
          include: ['tests/integration/**/*.test.{js,jsx}'],
          setupFiles: ['./tests/config/setup.js'],
          restoreMocks: true,
        },
      },
    ],
  },
});
