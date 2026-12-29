import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'./e2e',
  timeout:45000,
  expect:{timeout:10000},
  retries:process.env.CI?1:0,
  workers:1,
  reporter:process.env.CI?'github':'list',
  use:{...devices['Desktop Chrome'],baseURL:'http://127.0.0.1:3001',trace:'retain-on-failure'},
  webServer:{command:'npm run build && npm start',url:'http://127.0.0.1:3001/ready',reuseExistingServer:!process.env.CI,timeout:120000,env:{PORT:'3001',NODE_ENV:'test'}}
});
