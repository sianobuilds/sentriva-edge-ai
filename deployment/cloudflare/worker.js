import { DurableObject } from 'cloudflare:workers'

const PORT = 8000

export class SentrivaContainer extends DurableObject {
  starting

  async waitForPort() {
    const container = this.ctx.container
    if (!container.running) {
      container.start({
        image: container.images.replay,
        instance: 'standard-2',
        enableInternet: false,
        env: {
          SENTRIVA_ORIGIN: this.env.SENTRIVA_ORIGIN,
          SENTRIVA_SESSION_SECRET: this.env.SENTRIVA_SESSION_SECRET
        }
      })
      await container.setInactivityTimeout(120_000)
    }
    const port = container.getTcpPort(PORT)
    const deadline = Date.now() + 30_000
    while (Date.now() < deadline) {
      const response = await port.fetch('http://container/api/health', {signal: AbortSignal.timeout(1000)})
        .catch(() => null)
      if (response?.ok) {
        const health = await response.json().catch(() => null)
        if (health?.engine_available && health.replay_available) return port
      } else {
        await response?.body?.cancel()
      }
      await scheduler.wait(300)
    }
    throw new Error('Container readiness timed out')
  }

  async fetch(request) {
    this.starting ??= this.waitForPort().finally(() => { this.starting = undefined })
    const port = await this.starting.catch(() => null)
    if (!port) return new Response('Replay service is starting.', {status: 503, headers: {'Retry-After': '5'}})
    const url = new URL(request.url)
    url.protocol = 'http:'
    url.host = 'container'
    const forwarded = new Request(url, request)
    forwarded.headers.delete('host')
    forwarded.headers.delete('x-forwarded-for')
    forwarded.headers.delete('authorization')
    return port.fetch(forwarded)
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (!env.SENTRIVA_ORIGIN || (env.SENTRIVA_SESSION_SECRET?.length ?? 0) < 32) {
      return new Response('SENTRIVA deployment is awaiting configuration.', { status: 503 })
    }
    if (url.origin !== env.SENTRIVA_ORIGIN) {
      return new Response('Unknown deployment origin.', { status: 421 })
    }
    return env.SENTRIVA.getByName('sentriva-replay').fetch(request)
  }
}
