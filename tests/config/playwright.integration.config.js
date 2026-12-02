import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  testDir: path.resolve(__dirname, '../integration/live'),
  outputDir: path.resolve(__dirname, '../../test-results/integration'),
  timeout: 120000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: process.env.PHASE2_INTEGRATION_URL,
    channel: 'chrome',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  reporter: 'list',
});
