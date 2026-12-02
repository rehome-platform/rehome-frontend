import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isMatrix = process.env.E2E_MATRIX === '1' || process.env.E2E_MATRIX === 'true';

const matrixProjects = ['chrome', 'msedge'].flatMap((channel) =>
  [1440, 1280, 768].map((width) => ({
    name: `${channel}-${width}`,
    use: { channel, viewport: { width, height: 1000 } },
  })),
);

const defaultProjects = [
  {
    name: 'chrome-1440',
    use: { channel: 'chrome', viewport: { width: 1440, height: 1000 } },
  },
];

export default defineConfig({
  testDir: path.resolve(__dirname, '../e2e/mock-mode'),
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  workers: 2,
  timeout: 45000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:5182',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: isMatrix ? matrixProjects : defaultProjects,
  webServer: {
    command: 'npm.cmd run dev -- --host 127.0.0.1 --port 5182 --strictPort',
    url: 'http://127.0.0.1:5182',
    reuseExistingServer: false,
    env: { VITE_PHASE2_MOCK: 'true', VITE_API_BASE_URL: 'http://127.0.0.1:5182' },
  },
});
