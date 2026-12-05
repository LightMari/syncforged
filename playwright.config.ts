import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const systemChrome = '/usr/bin/google-chrome';
const useSystemChrome = !process.env.CI && fs.existsSync(systemChrome);

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4183',
    headless: true,
    launchOptions: useSystemChrome ? { executablePath: systemChrome } : undefined,
  },
  webServer: [
    {
      command: 'PORT=2244 npm run server',
      url: 'http://127.0.0.1:2244/health',
      reuseExistingServer: false,
      timeout: 15_000,
    },
    {
      command: 'VITE_WS_URL=ws://127.0.0.1:2244 npx vite --host 127.0.0.1 --port 4183 --strictPort --bypass-lock',
      url: 'http://127.0.0.1:4183/',
      reuseExistingServer: false,
      timeout: 20_000,
    },
  ],
});
