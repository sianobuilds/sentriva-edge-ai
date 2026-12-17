import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './replay-tests',
  workers: 1,
  outputDir: './test-results/replay',
  use: {baseURL: process.env.SENTRIVA_REPLAY_URL || 'http://127.0.0.1:8787', viewport:{width:1440,height:900},
    screenshot:'only-on-failure', trace:'retain-on-failure'},
})
