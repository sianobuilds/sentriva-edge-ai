import { useEffect, useState } from 'react'
import type { VideoStage } from '../components/VideoStage'
import { api } from '../stores/api'
import type { Config, EventRecord, Frame, ModelIndex, Scenario, Status, SystemStatus, VideoSource } from '../types'

const idle: Status = {state: 'idle', source_id: null, mode: null, run_id: null, model_id: null}
type EventMessage = {sequence: number} & ({events: EventRecord[]} | {event: EventRecord})

export function useRuntime() {
  const [initialized, setInitialized] = useState(false)
  const [online, setOnline] = useState(false)
  const [frame, setFrame] = useState<Frame | null>(null)
  const [status, setStatus] = useState<Status>(idle)
  const [events, setEvents] = useState<EventRecord[]>([])
  const [system, setSystem] = useState<SystemStatus | null>(null)
  const [config, setConfig] = useState<Config | null>(null)
  const [modelIndex, setModelIndex] = useState<ModelIndex | null>(null)
  const [videos, setVideos] = useState<VideoSource[]>([])
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [failure, setFailure] = useState('')
  const refreshConfig = async () => setConfig(await api<Config>('/api/configuration'))
  const refreshModels = async () => setModelIndex(await api<ModelIndex>('/api/models'))
  const refreshVideos = async () => setVideos(await api<VideoSource[]>('/api/videos'))
  useEffect(() => {
    let alive = true
    let retry: number
    async function bootstrap() {
      try {
        const current = await api<Config>('/api/configuration')
        const [model, sources, demos, initialEvents] = await Promise.all([
          api<ModelIndex>('/api/models'), api<VideoSource[]>('/api/videos'), api<Scenario[]>('/api/demo/scenarios'),
          api<EventRecord[]>('/api/events?limit=30')
        ])
        if (!alive) return
        setConfig(current); setModelIndex(model); setVideos(sources); setScenarios(demos); setEvents(initialEvents)
        setFailure(''); setInitialized(true)
      } catch (error) {
        if (alive) {
          setFailure((error as Error).message)
          retry = window.setTimeout(bootstrap, 1800)
        }
      }
    }
    void bootstrap()
    return () => { alive = false; clearTimeout(retry) }
  }, [])
  useEffect(() => {
    if (!initialized) return
    let alive = true
    const sockets: Record<string, WebSocket> = {}
    const timers: Record<string, number> = {}
    const origin = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
    const connect = <T,>(path: string, receive: (message: T) => void) => {
      const ws = new WebSocket(`${origin}/ws/${path}`)
      sockets[path] = ws
      ws.onmessage = message => {
        try { receive(JSON.parse(message.data)) } catch { /* Wait for the next valid message. */ }
      }
      ws.onopen = () => { if (path === 'inference') setOnline(true) }
      ws.onclose = () => {
        if (!alive) return
        if (path === 'inference') setOnline(false)
        timers[path] = window.setTimeout(() => connect(path, receive), 1100)
      }
    }
    connect<{frame: Frame | null; status: Status}>('inference', data => { setFrame(data.frame); setStatus(data.status) })
    connect<EventMessage>('events', message => {
      if ('events' in message) {
        setEvents(message.events)
      } else {
        const event = message.event
        setEvents(previous => [event, ...previous.filter(item => item.id !== event.id)]
          .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at) || b.id.localeCompare(a.id)).slice(0, 30))
      }
    })
    connect<SystemStatus>('system', setSystem)
    return () => {
      alive = false
      Object.values(sockets).forEach(socket => socket.close())
      Object.values(timers).forEach(clearTimeout)
    }
  }, [initialized])
  return {frame, status, setStatus, online, events, system, config, setConfig, refreshConfig, videos, refreshVideos,
    modelIndex, refreshModels, scenarios, failure}
}

export type Runtime = ReturnType<typeof useRuntime> & {
  request?: typeof api
  Stage?: typeof VideoStage
  publicAnalytics?: boolean
  resetZones?: (empty: boolean) => void
}
