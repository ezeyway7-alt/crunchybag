import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'./browser-tests',
  outputDir:'./.local/browser-results',
  workers:1,
  use:{baseURL:'http://127.0.0.1:3200',channel:'chrome',headless:true},
  webServer:{command:'node server.mjs',cwd:import.meta.dirname,url:'http://127.0.0.1:3200',reuseExistingServer:false,
    env:{LAB_MODE:'dry-run',LAB_PORT:'3200',LAB_RECIPIENT:'',LAB_ADMIN_TOKEN:'browser-test-token',LAB_DATA_DIR:'.local/browser-ledger'}},
});
