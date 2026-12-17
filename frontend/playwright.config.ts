import { defineConfig } from '@playwright/test'
import { copyFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const externalServer = process.env.SENTRIVA_TEST_URL
const localServer = 'http://127.0.0.1:8766'
const project = fileURLToPath(new URL('..', import.meta.url))

function localTestServer() {
  const cache = join(project, '.cache')
  mkdirSync(cache, {recursive: true})
  const state = mkdtempSync(join(cache, 'portal-tests-'))
  const benchmarks = join(state, 'benchmarks')
  mkdirSync(benchmarks)
  for (const precision of ['fp32', 'int8']) {
    const name = `benchmark_${precision}.json`
    try {
      copyFileSync(join(project, 'reports', 'benchmarks', name), join(benchmarks, name))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return {
    command: '.venv/bin/python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8766 --ws websockets',
    cwd: project,
    url: `${localServer}/api/health`,
    env: {SENTRIVA_STATE: state, SENTRIVA_BENCHMARK_DIR: benchmarks},
    reuseExistingServer: false,
  }
}

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: externalServer || localServer,
    viewport: {width: 1440, height: 900},
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  webServer: externalServer ? undefined : localTestServer()
})
