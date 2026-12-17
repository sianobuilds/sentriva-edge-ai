import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, CircleStop, Crosshair, Maximize, Pause, Play, Upload } from 'lucide-react'
import { ActiveEvents } from '../components/ActiveEvents'
import { Field, Metric, Notice, Panel, count, modeKey, seconds } from '../components/Primitives'
import { VideoStage, defaultOverlay } from '../components/VideoStage'
import type { Runtime } from '../hooks/runtime'
import { api, json } from '../stores/api'
import type { Mode, Status, VideoSource } from '../types'
import { useAction } from '../features/useAction'

export function Monitor({r, openHistory}: {r: Runtime; openHistory: () => void}) {
  const {t} = useTranslation()
  const [sourceId, setSourceId] = useState(r.status.mode !== 'SYNTHETIC SCENARIO TEST' ? r.status.source_id || 'logistics' : 'logistics')
  const [mode, setMode] = useState<Mode>(r.status.mode === 'RECORDED INFERENCE REPLAY' ? r.status.mode : 'LIVE INFERENCE')
  const [overlay, setOverlay] = useState(defaultOverlay)
  const [seek, setSeek] = useState<number>()
  const file = useRef<HTMLInputElement>(null)
  const full = useRef<HTMLDivElement>(null)
  const a = useAction()
  const selected = r.videos.find(item => item.id === sourceId)
  useEffect(() => {
    if (selected?.live_available === false && selected.replay_available) setMode('RECORDED INFERENCE REPLAY')
  }, [selected?.id, selected?.live_available, selected?.replay_available])
  const visibleSource = r.videos.find(item => item.id === r.frame?.source_id) || selected
  const running = r.status.state === 'running' && r.status.mode !== 'SYNTHETIC SCENARIO TEST'
  const paused = r.status.state === 'paused' && r.status.mode !== 'SYNTHETIC SCENARIO TEST'
  const liveFrame = r.frame?.mode !== 'SYNTHETIC SCENARIO TEST' ? r.frame : null
  const activeSource = running || paused ? r.videos.find(item => item.id === r.status.source_id) : undefined
  const duration = activeSource ? activeSource.duration : selected?.duration
  const playhead = seek ?? liveFrame?.timestamp ?? 0
  async function start(at = 0, useActive = false) {
    const input = useActive && activeSource ? activeSource : selected
    if (!input?.available) return
    const inputMode = useActive && activeSource ? r.status.mode : mode
    const modelId = useActive && activeSource ? r.status.model_id : r.modelIndex?.active
    const status = await api<Status>('/api/inference/start', json('POST', {
      source_id: input.id, model_id: modelId || 'fp32', mode: inputMode, seek: input.duration ? at : 0
    }))
    r.setStatus(status); setSeek(undefined); await r.refreshConfig()
  }
  const transport = () => void a.run(async () => {
    if (running || paused) r.setStatus(await api<Status>(`/api/inference/pause?paused=${running}`, json('POST')))
    else await start(seek || 0)
  })
  const overlays = [['boxes','bounds'], ['ids','ids'], ['scores','confidence'], ['trail','trails'],
    ['zones','zones'], ['lines','lines'], ['forecast','forecast']] as const
  return <>
    <Notice message={a.message || r.status.error || r.failure} error={a.failed || Boolean(r.status.error || r.failure)} />
    <div className="workbench">
      <div className="workbench-main">
        <Panel className="video-panel" title={<><Camera size={17} />{t('stream')} <span className="channel">CH 01</span></>}
          action={<button className="icon-button" title={t('fullscreen')} aria-label={t('fullscreen')} onClick={() => void full.current?.requestFullscreen()}><Maximize size={17}/></button>}>
          <div ref={full} className="fullscreen-body">
            <VideoStage frame={liveFrame} status={r.status} source={visibleSource}
              zones={liveFrame?.mode === 'RECORDED INFERENCE REPLAY' ? [] : r.config?.zones}
              lines={liveFrame?.mode === 'RECORDED INFERENCE REPLAY' ? [] : r.config?.lines} overlays={overlay} />
          </div>
          <div className="transport">
            <button className="icon-button" title={t(running ? 'pause' : paused ? 'resume' : 'play')} aria-label={t(running ? 'pause' : paused ? 'resume' : 'play')}
              disabled={a.busy || !(activeSource || selected)?.available} onClick={transport}>{running ? <Pause size={17} /> : <Play size={17} />}</button>
            <button className="icon-button" aria-label={t('stop')} disabled={!running && !paused} onClick={() =>
              void a.run(async () => r.setStatus(await api<Status>('/api/inference/stop', json('POST'))))}><CircleStop size={17} /></button>
            <span className="time-code">{seconds(playhead)}</span>
            <input type="range" className="seek" aria-label={t('seek')} min={0} max={Math.max(.1, (duration || .1) - .1)}
              step={.1} value={playhead} disabled={!duration} onChange={event => setSeek(+event.target.value)}
              onPointerUp={() => {if (seek != null && (running || paused)) void a.run(() => start(seek, true))}}
              onKeyUp={event => {if (event.key === 'Enter' && seek != null) void a.run(() => start(seek, true))}} />
            <span className="time-code">{seconds(duration)}</span>
          </div>
        </Panel>
        <div className="metric-grid">
          <Metric label={t('people')} value={liveFrame ? liveFrame.tracks.filter(track => track.class_id === 0 && track.tracking_status !== 'OCCLUDED').length : '—'} />
          <Metric label={t('vehicles')} value={liveFrame ? liveFrame.tracks.filter(track => track.class_id === 1 && track.tracking_status !== 'OCCLUDED').length : '—'} />
          <Metric label={t('activeEvents')} value={count(liveFrame?.active_events)} />
          <Metric label={t('latency')} value={count(liveFrame?.inference_ms, 1)} unit="ms" />
          <Metric label={t('processing')} value={count(liveFrame?.processing_fps, 1)} />
          <Metric label={t('videoFps')} value={count(liveFrame?.video_fps, 1)} />
          <Metric label={t('dropped')} value={count(liveFrame?.dropped_frames)} />
        </div>
        <div className="stage-foot"><span>{t('backend')} <b>{liveFrame?.backend || '—'}</b></span>
          <span>{liveFrame?.timestamp_source || '—'} · Q {count(liveFrame?.queue_depth)}</span>
          {visibleSource?.source && <a href={visibleSource.source} target="_blank" rel="noreferrer">{t('license')} ↗</a>}</div>
        {visibleSource?.usage_notice && <div className="asset-credit"><span>{visibleSource.credit}</span>
          <span>{visibleSource.usage_notice}</span></div>}
      </div>
      <div className="sidebar">
        <Panel title={<><Crosshair size={17} />{t('source')}</>}>
          <div className="panel-body form-stack">
            <Field label={t('source')}><select aria-label={t('source')} value={sourceId} onChange={event => {setSourceId(event.target.value); setSeek(undefined); setMode('LIVE INFERENCE')}}>
              {!r.videos.length && <option value="logistics">{t('sample')}</option>}
              {r.videos.map(item => <option key={item.id} disabled={!item.available} value={item.id}>{item.name}</option>)}
            </select></Field>
            <div className="form-two">
              <Field label={t('mode')}><select aria-label={t('mode')} value={mode} onChange={event => setMode(event.target.value as Mode)}>
                <option value="LIVE INFERENCE" disabled={selected?.live_available === false}>{t(modeKey['LIVE INFERENCE'])}</option>
                <option value="RECORDED INFERENCE REPLAY" disabled={!selected?.replay_available}>{t(modeKey['RECORDED INFERENCE REPLAY'])}</option>
              </select></Field>
              <Field label={t('model')}><select aria-label={t('model')} value={r.modelIndex?.active || 'fp32'} disabled={mode !== 'LIVE INFERENCE'}
                onChange={event => {const id = event.target.value; void a.run(async () => {await api('/api/models/activate', json('POST', {model_id: id})); await r.refreshModels()})}}>
                {r.modelIndex?.items.map(item => <option key={item.id} value={item.id} disabled={!item.installed}>{item.id.toUpperCase()}</option>)}
                {!r.modelIndex?.items.length && <option value="fp32">FP32</option>}
              </select></Field>
            </div>
            <button className="button primary" disabled={!selected?.available || a.busy} onClick={() => void a.run(() => start(activeSource && activeSource.id !== sourceId ? 0 : seek || 0))}><Play size={15} />{t('start')}</button>
            <input className="sr-only" ref={file} type="file" accept=".mp4,.mov,video/mp4,video/quicktime" onChange={event => {
              const value = event.target.files?.[0]; event.target.value = ''
              if (value) void a.run(async () => {
                const upload = await api<VideoSource>(`/api/videos/upload?filename=${encodeURIComponent(value.name)}`,
                  {method: 'POST', headers: {'Content-Type': value.type || 'application/octet-stream'}, body: value})
                await r.refreshVideos(); setSourceId(upload.id); setMode('LIVE INFERENCE'); setSeek(undefined)
              })
            }} />
            <button className="button secondary" onClick={() => file.current?.click()} disabled={a.busy || selected?.live_available === false}><Upload size={15} />{t('upload')}</button>
          </div>
        </Panel>
        <Panel title={t('overlays')}><div className="toggle-grid">{overlays.map(([key, label]) =>
          <label key={key}><input type="checkbox" checked={overlay[key]} onChange={e => setOverlay({...overlay, [key]: e.target.checked})}/>{t(label)}</label>)}
        </div></Panel>
        <ActiveEvents events={r.events} onHistory={openHistory} />
      </div>
    </div>
  </>
}
