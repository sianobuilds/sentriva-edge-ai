import { useEffect, useRef, useState } from 'react'
import { BarChart3, Camera, Crosshair, Globe2, Maximize, Pause, Play, Radio, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Empty, Field, Notice, Panel, count, megabytes, seconds } from '../components/Primitives'
import { defaultOverlay, VideoStage } from '../components/VideoStage'
import type { Benchmark, Evaluation, Frame, Point, Status, Track, VideoSource, Zone } from '../types'

const mode = 'RECORDED INFERENCE REPLAY'
const clipPath = '/replay/clip.webm'
const sourcePage = 'https://www.dvidshub.net/video/946396/logistics-forklift-operations'
const notice = 'The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement.'
const tabs = [{id:'monitor', icon:Camera}, {id:'zones', icon:Crosshair}, {id:'models', icon:BarChart3}] as const
type Page = typeof tabs[number]['id']
type RecordedFrame = Pick<Frame, 'frame_index'|'timestamp'|'width'|'height'|'timestamp_source'> & {tracks: Omit<Track, 'ground_position'>[]}
type Replay = {model: string; frames: RecordedFrame[]}
const copy = {
  ja: {scope:'公開リプレイ | 記録済みの CPU 推論を動画と同期して表示します。設定はこのブラウザーに保存され、記録済み判定は変わりません。', privacy:'元の解像度を維持し、顔やヘルメットの識別部分をぼかしています。音声は削除済みです。検出枠は元映像の記録値です。', error:'公開リプレイのデータを読み込めませんでした。', model:'保持データ 213 枚で評価した結果'},
  en: {scope:'Public replay | Recorded CPU inference synchronized to the clip. Settings stay in this browser and leave the recorded results fixed.', privacy:'Faces and identifying helmet markings are blurred at the original video resolution. Audio was removed. Detection boxes come from the original recording run.', error:'The public replay data could not be loaded.', model:'Evaluation on 213 held-out images'},
  ko: {scope:'공개 리플레이 | 저장된 CPU 추론을 영상과 동기화합니다. 설정은 이 브라우저에 저장되며 기록된 판정은 그대로 유지됩니다.', privacy:'원본 해상도를 유지하고 얼굴과 헬멧의 식별 표식만 흐리게 처리했습니다. 음성은 제거했습니다. 검출 박스는 원본 영상의 추론 기록을 사용합니다.', error:'공개 리플레이 데이터를 읽을 수 없습니다.', model:'홀드아웃 이미지 213장 평가 결과'},
}
const percentage = (value: number) => `${count(value * 100, 2)} %`

function loadPreference<T>(key: string, initial: T): T {
  try { const saved = localStorage.getItem(key); return saved ? JSON.parse(saved) : initial } catch { return initial }
}

function savePreference(key: string, value: unknown) {
  try {localStorage.setItem(key, JSON.stringify(value))} catch { /* Browser storage is optional. */ }
}

function currentFrame(frames: RecordedFrame[], time: number) {
  let low = 0, high = frames.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (frames[mid].timestamp <= time) low = mid + 1
    else high = mid
  }
  return frames[Math.max(0, low - 1)]
}

async function asset<T>(name: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/replay/${name}.json`, {signal})
  if (!response.ok) throw new Error(response.statusText)
  return response.json()
}

export function PublicReplay() {
  const {t, i18n} = useTranslation()
  const messages = copy[i18n.language as keyof typeof copy] || copy.ja
  const [page, setPage] = useState<Page>(() => tabs.find(tab => `#${tab.id}` === location.hash)?.id || 'monitor')
  const [replay, setReplay] = useState<Replay>()
  const [clip, setClip] = useState<string>()
  const [metrics, setMetrics] = useState<Evaluation>()
  const [benchmarks, setBenchmarks] = useState<Benchmark[]>([])
  const [failed, setFailed] = useState(false)
  const [overlays, setOverlays] = useState(() => ({...defaultOverlay, ...loadPreference('sentriva-replay-overlays', {})}))
  const [zone, setZone] = useState<Zone | null>(() => loadPreference('sentriva-replay-zone', null))
  const [points, setPoints] = useState<Point[]>(() => zone?.vertices || [])
  const [name, setName] = useState(zone?.name || '')
  const [color, setColor] = useState(zone?.color || '#24b8d3')
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const video = useRef<HTMLVideoElement>(null)
  const fullscreen = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    let localClip: string | undefined
    // Fetch the compact clip once so seeking works even without HTTP byte ranges.
    const media = fetch(clipPath, {signal:controller.signal}).then(response => {
      if (!response.ok) throw new Error(response.statusText)
      return response.blob()
    })
    void Promise.all([asset<Replay>('tracks', controller.signal), asset<Evaluation>('metrics', controller.signal),
      asset<Benchmark>('benchmark-fp32', controller.signal), asset<Benchmark>('benchmark-int8', controller.signal), media])
      .then(([tracks, scores, fp32, int8, blob]) => {
        if (controller.signal.aborted) return
        localClip = URL.createObjectURL(blob)
        setClip(localClip); setReplay(tracks); setMetrics(scores); setBenchmarks([fp32, int8])
      })
      .catch(() => {if (!controller.signal.aborted) setFailed(true)})
    return () => {controller.abort(); if (localClip) URL.revokeObjectURL(localClip)}
  }, [])
  useEffect(() => {
    if (page === 'models') return
    const timer = window.setInterval(() => {
      const media = video.current
      if (!media) return
      setTime(Math.round(media.currentTime * 100) / 100)
      if (Number.isFinite(media.duration)) setDuration(media.duration)
    }, 65)
    return () => window.clearInterval(timer)
  }, [page])

  const source: VideoSource = {id:'public-logistics', available:Boolean(clip), kind:'RECORDED_VIDEO',
    name:'Logistics Forklift Operations', url:clip}
  const pick = replay && currentFrame(replay.frames, time)
  const frame: Frame | null = pick ? {...pick, tracks:pick.tracks.map(track => ({...track,ground_position:null})),
    run_id:'public-replay', mode, source_id:source.id, model_id:'fp32', pairs:[], speed:[], events:[],
    active_events:0, revision:0, calibration:{valid:false, rms:null, reason:''}, inference_ms:null,
    processing_fps:null, video_fps:null, dropped_frames:0, backend:'', queue_depth:0, drop_policy:''} : null
  const status: Status = {state: playing ? 'running' : 'paused', mode, source_id:source.id,
    model_id:'fp32', run_id:'public-replay'}
  const overlayOptions = [['boxes','bounds'], ['ids','ids'], ['scores','confidence'], ['trail','trails'], ['zones','zones']] as const
  const navigate = (id: Page) => {
    if (id === 'models') {video.current?.pause(); setPlaying(false)}
    setPage(id)
    history.replaceState(null, '', `#${id}`)
  }
  const saveZone = () => {
    const next: Zone = {id:'preview-zone', name:name.trim(), color, enabled:true, type:'PEDESTRIAN_ZONE', vertices:points}
    setZone(next); savePreference('sentriva-replay-zone', next)
  }
  const saved = zone && zone.name === name.trim() && zone.color === color && zone.vertices === points

  return <>
    <header className="header"><div className="header-inner">
      <a href="#monitor" className="brand" onClick={event => {event.preventDefault(); navigate('monitor')}} aria-label="SENTRIVA Edge AI">
        <span className="brand-icon"><ShieldCheck size={23}/></span><span><b>SENTRIVA <em>Edge AI</em></b><small>INDUSTRIAL SAFETY INTELLIGENCE</small></span>
      </a>
      <div className="header-data"><span className="header-model" title={replay?.model}>FP32 · E10</span>
        <span className="mode-tag"><Radio size={14}/>{t('replayMode')}</span>
        <label className="language"><Globe2 size={15}/><select aria-label="Language" value={i18n.language}
          onChange={event => void i18n.changeLanguage(event.target.value)}><option value="ja">日本語</option><option value="en">English</option><option value="ko">한국어</option></select></label>
      </div>
    </div><nav className="navigation" aria-label="SENTRIVA">{tabs.map(({id,icon:Icon}) =>
      <button key={id} type="button" aria-current={page === id ? 'page' : undefined} onClick={() => navigate(id)}
        className={page === id ? 'nav-tab active' : 'nav-tab'}><Icon size={15}/>{t(id)}</button>)}</nav></header>

    <main className="app-main"><div className="page-heading"><div><h1>{t(page)}</h1><p>{messages.scope}</p></div></div>
      <Notice message={failed ? messages.error : undefined} error={failed}/>
      {page === 'models' ? <Panel title={messages.model}>
        {!metrics ? <Empty>{t('unmeasured')}</Empty> : <div className="table-wrap"><table><thead><tr>
          {[t('model'),t('classes'),'Precision','Recall','AP50','mAP50–95'].map(label => <th scope="col" key={label}>{label}</th>)}
        </tr></thead><tbody>{Object.entries(metrics.models).flatMap(([id, entry]) => Object.entries(entry.classes).map(([label, score]) =>
          <tr key={id + label}><th scope="row">{id.toUpperCase()}</th><td>{label}</td><td>{percentage(score.precision)}</td>
            <td>{percentage(score.recall)}</td><td>{percentage(score.ap50)}</td><td>{percentage(score.map50_95)}</td></tr>))}</tbody></table></div>}
        {!!benchmarks.length && <div className="table-wrap"><table><thead><tr><th>{t('model')}</th><th>{t('size')}</th><th>{t('average')}</th><th>Runtime</th></tr></thead>
          <tbody>{benchmarks.map(item => <tr key={item.model}><th>{item.model.toUpperCase()}</th><td>{megabytes(item.size_bytes)}</td>
            <td>{count(item.mean_ms,2)} ms</td><td>{item.os} · {item.runtime}</td></tr>)}</tbody></table></div>}
      </Panel> : <div className="workbench"><div className="workbench-main">
        <Panel className="video-panel" title={<><Camera size={17}/>{source.name}</>} action={<button className="icon-button"
          aria-label={t('fullscreen')} onClick={() => void fullscreen.current?.requestFullscreen()}><Maximize size={17}/></button>}>
          <div ref={fullscreen} className="fullscreen-body"><VideoStage frame={frame} status={status} source={source}
            browserReplay={{video, onPlayback:setPlaying}} imageUrl="/replay/poster.jpg" overlays={overlays} zones={page === 'monitor' && zone ? [zone] : []}
            edit={page === 'zones' ? {kind:'polygon', color, points, onPoint:(point, index) => setPoints(current =>
              index === undefined ? (current.length < 32 ? [...current, point] : current) : current.map((old, i) => i === index ? point : old))} : undefined}/></div>
          <div className="transport"><button className="icon-button" disabled={!frame} aria-label={t(playing ? 'pause' : 'play')} onClick={() => {
            if (video.current?.paused) void video.current.play().catch(() => setFailed(true))
            else video.current?.pause()
          }}>{playing ? <Pause size={17}/> : <Play size={17}/>}</button><span className="time-code">{seconds(time)}</span>
          <input className="seek" type="range" step="0.05" min="0" max={duration || 1} disabled={!duration} value={Math.min(time, duration)}
            aria-label={t('seek')} onChange={event => {if (video.current) video.current.currentTime = Number(event.target.value); setTime(Number(event.target.value))}}/>
          <span className="time-code">{seconds(duration)}</span></div>
        </Panel><div className="asset-credit"><p>{messages.privacy}</p><p>{notice}</p>
          <a href={sourcePage} target="_blank" rel="noreferrer">Amanda Rae Moreno · USACE Logistics Activity · DVIDS ↗</a></div>
      </div><div className="sidebar"><Panel title={t('overlays')}><div className="toggle-grid">
        {overlayOptions.map(([key,label]) => <label key={key}><input type="checkbox" checked={overlays[key]} onChange={event => {
          const next = {...overlays,[key]:event.target.checked}; setOverlays(next); savePreference('sentriva-replay-overlays', next)
        }}/>{t(label)}</label>)}
      </div></Panel>{page === 'zones' && <Panel title={t('zones')}><div className="panel-body form-stack">
        <Field label={t('name')}><input aria-label={t('name')} maxLength={48} value={name} onChange={event => setName(event.target.value)}/></Field>
        <Field label={t('color')}><input type="color" aria-label={t('color')} value={color} onChange={event => setColor(event.target.value)}/></Field>
        <span className="tag">{t('vertices')} · {points.length}</span>
        <div className="button-row"><button className="button primary" disabled={!name.trim() || points.length < 3} onClick={saveZone}>{t('save')}</button>
          <button className="button secondary" onClick={() => {setPoints([]); setName(''); setZone(null); savePreference('sentriva-replay-zone', null)}}>{t('reset')}</button></div>
        <Notice message={saved ? t('saved') : undefined}/>
      </div></Panel>}</div></div>}
    </main><footer><span><ShieldCheck size={14}/>{t('certification')}</span><span className="mono">SENTRIVA · REPLAY</span></footer>
  </>
}
