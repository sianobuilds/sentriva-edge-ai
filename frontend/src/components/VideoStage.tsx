import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { Camera, Crosshair } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CalibrationPoint, Frame, Point, SpeedLine, Status, VideoSource, Zone } from '../types'
import { modeKey, seconds } from './Primitives'

export interface Overlay {boxes: boolean; ids: boolean; scores: boolean; trail: boolean; zones: boolean; lines: boolean; forecast: boolean}
export const defaultOverlay: Overlay = {boxes: true, ids: true, scores: true, trail: true, zones: true, lines: true, forecast: true}
interface Edit {points: Point[]; onPoint: (point: Point, index?: number) => void; kind: 'polygon' | 'points' | 'lines'; color: string}
interface Props {
  frame: Frame | null; status: Status; source?: VideoSource; zones?: Zone[]; lines?: SpeedLine[]; calibration?: CalibrationPoint[]
  overlays?: Overlay; selectedPair?: string; edit?: Edit; compact?: boolean; imageUrl?: string
  browserReplay?: {video: RefObject<HTMLVideoElement>; onPlayback: (playing: boolean) => void; onReady?: (video: HTMLVideoElement) => void}
  syntheticPreview?: boolean
}

export function VideoStage({frame, status, source, zones = [], lines = [], calibration = [], overlays = defaultOverlay,
                            selectedPair, edit, compact, imageUrl, browserReplay, syntheticPreview}: Props) {
  const {t} = useTranslation()
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const internalVideo = useRef<HTMLVideoElement>(null)
  const video = browserReplay?.video || internalVideo
  const [viewport, setViewport] = useState({width: 0, height: 0})
  const [aspect, setAspect] = useState(16 / 9)
  const activeDrag = useRef<number>()
  const replay = frame?.mode === 'RECORDED INFERENCE REPLAY'
  const poster = browserReplay ? imageUrl : source?.id === 'logistics' && source.available ? '/api/videos/logistics/poster' : undefined
  const feed = imageUrl || (frame?.jpeg ? `data:image/jpeg;base64,${frame.jpeg}` : poster)
  const ratio = frame && frame.height ? frame.width / frame.height : aspect
  const width = Math.min(viewport.width, viewport.height * ratio)
  const height = width / ratio
  const left = (viewport.width - width) / 2
  const top = (viewport.height - height) / 2
  const bounds = {left, top, width, height}
  const px = ([x,y]: Point): Point => [left + width * x, top + height * y]

  useEffect(() => {
    if (!wrap.current) return
    const observer = new ResizeObserver(([entry]) => setViewport({width: entry.contentRect.width, height: entry.contentRect.height}))
    observer.observe(wrap.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (browserReplay || !replay || !video.current || !frame) return
    const element = video.current
    if (element.readyState && Math.abs(element.currentTime - frame.timestamp) > .25) element.currentTime = frame.timestamp
    if (status.state === 'running' && element.paused) void element.play().catch(() => {})
    if (status.state !== 'running' && !element.paused) element.pause()
  }, [replay, frame, status.state, browserReplay, video])
  useEffect(() => {
    const surface = canvas.current
    if (!surface || width <= 0 || height <= 0) return
    const ctx = surface.getContext('2d')
    if (!ctx) return
    const density = Math.min(window.devicePixelRatio || 1, 2)
    const [cw, ch] = [Math.round(viewport.width * density), Math.round(viewport.height * density)]
    if (surface.width !== cw || surface.height !== ch) { surface.width = cw; surface.height = ch }
    ctx.setTransform(density, 0, 0, density, 0, 0)
    ctx.clearRect(0, 0, viewport.width, viewport.height)
    ctx.save()
    ctx.beginPath(); ctx.rect(left, top, width, height); ctx.clip()
    const path = (points: Point[], color: string, closed = false, fill?: string, dash = false) => {
      if (points.length < 2) return
      ctx.beginPath(); ctx.moveTo(...px(points[0]))
      points.slice(1).forEach(point => ctx.lineTo(...px(point)))
      if (closed) ctx.closePath()
      if (fill) { ctx.fillStyle = fill; ctx.fill() }
      ctx.lineWidth = 1.7; ctx.strokeStyle = color; ctx.setLineDash(dash ? [6,5] : []); ctx.stroke(); ctx.setLineDash([])
    }
    const dot = (point: Point, color: string, text?: string) => {
      const [x, y] = px(point)
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill()
      ctx.strokeStyle = '#09151e'; ctx.lineWidth = 1; ctx.stroke()
      if (text) { ctx.fillStyle = '#f0f4f8'; ctx.font = '600 11px Inter, sans-serif'; ctx.fillText(text, x + 8, y + 4) }
    }
    if (syntheticPreview) {
      ctx.fillStyle='#111d29';ctx.fillRect(left,top,width,height)
      for (let i=0;i<=20;i++) path([[i/20,0],[i/20,1]],'#213546')
      for (let i=0;i<=12;i++) path([[0,i/12],[1,i/12]],'#213546')
      path([[.04,.13],[.96,.13],[.96,.91],[.04,.91]],'#48617a',true)
      path([[.04,.44],[.96,.44]],'#536778',false,undefined,true)
      path([[.04,.76],[.96,.76]],'#536778',false,undefined,true)
      for (const track of frame?.tracks || []) {
        const [x,y,w,h]=track.bbox
        const [sx,sy]=px([x,y])
        if (track.class_id===0) {
          dot([x+w/2,y+h*.18],'#84effe')
          path([[x+w/2,y+h*.27],[x+w/2,y+h*.72],[x+w*.24,y+h]],'#84effe')
          path([[x+w/2,y+h*.72],[x+w*.76,y+h]],'#84effe')
        } else {
          ctx.fillStyle='#ac7938';ctx.fillRect(sx+w*width*.13,sy+h*height*.34,w*width*.65,h*height*.54)
          path([[x+w*.78,y+h*.76],[x+w,y+h*.76]],'#ffcf87')
          path([[x+w*.78,y+h*.87],[x+w,y+h*.87]],'#ffcf87')
          dot([x+w*.25,y+h*.87],'#16202a');dot([x+w*.66,y+h*.87],'#16202a')
        }
      }
    }
    if (overlays.zones) zones.filter(zone => zone.enabled).forEach(zone => path(zone.vertices, zone.color, true, zone.color + '29'))
    if (overlays.lines) lines.filter(line => line.enabled).forEach(line => {
      path(line.a, '#24B8D3', false, undefined, true)
      path(line.b, '#F5B657', false, undefined, true)
      if (line.a[0]) dot(line.a[0], '#24B8D3', 'A')
      if (line.b[0]) dot(line.b[0], '#F5B657', 'B')
    })
    const pair = frame?.pairs.find(item => `${item.person}:${item.forklift}` === selectedPair)
    frame?.tracks.forEach(track => {
      if (pair && ![pair.person, pair.forklift].includes(track.track_id)) return
      const color = track.class_id === 0 ? '#40DBEE' : '#FFC267'
      const [x, y, w, h] = track.bbox
      const [sx, sy] = px([x,y])
      ctx.globalAlpha = track.tracking_status === 'OCCLUDED' ? .38 : 1
      if (overlays.trail) path(track.trail, color)
      if (overlays.boxes) { ctx.lineWidth = 1.8; ctx.strokeStyle = color; ctx.strokeRect(sx, sy, width * w, height * h) }
      if (overlays.ids || overlays.scores) {
        ctx.font = '600 11px Inter, sans-serif'
        const label = `${track.class_name}${overlays.ids ? ` #${track.track_id}` : ''}${overlays.scores ? ` ${Math.round(track.confidence * 100)}%` : ''}`
        const labelY = Math.max(top, sy - 17)
        ctx.fillStyle = color; ctx.fillRect(sx, labelY, ctx.measureText(label).width + 10, 16)
        ctx.fillStyle = '#07121a'; ctx.fillText(label, sx + 5, labelY + 11.5)
      }
      ctx.globalAlpha = 1
    })
    if (overlays.forecast) {
      const predictions = pair ? [pair] : (frame?.pairs.filter(item => ['WARNING','CRITICAL','CAUTION'].includes(item.risk)) || [])
      for (const item of predictions) {
        for (const [id, future, color] of [[item.person, item.person_future_image, '#40DBEE'],
          [item.forklift, item.forklift_future_image, '#FFC267']] as const) {
          const track = frame?.tracks.find(track => track.track_id === id)
          if (track && future) path([track.image_position, future], color, false, undefined, true)
        }
        if (item.collision_image) dot(item.collision_image, '#EF5350', 'CPA/TTC')
      }
    }
    calibration.forEach((point, index) => dot(point.image, '#92e2ba', `${index + 1}`))
    if (edit) {
      if (edit.kind === 'polygon') path(edit.points, edit.color, edit.points.length >= 3, edit.color + '30')
      if (edit.kind === 'lines') { path(edit.points.slice(0, 2), '#24B8D3'); path(edit.points.slice(2), '#F5B657') }
      edit.points.forEach((point, index) => dot(point, edit.kind === 'lines' && index >= 2 ? '#F5B657' : edit.color,
        edit.kind === 'lines' ? ['A1', 'A2', 'B1', 'B2'][index] : String(index + 1)))
    }
    ctx.restore()
  })
  function relative(event: ReactPointerEvent<HTMLCanvasElement>, clamp = false): Point | undefined {
    if (width <= 0 || height <= 0) return
    const box = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - box.x - left) / width, y = (event.clientY - box.y - top) / height
    if (!clamp && (x < 0 || x > 1 || y < 0 || y > 1)) return
    return [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]
  }
  function pointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    const point = relative(event)
    if (!edit || !point) return
    const index = edit.points.findIndex(other => Math.hypot((other[0] - point[0]) * width, (other[1] - point[1]) * height) < 13)
    if (index >= 0) { activeDrag.current = index; event.currentTarget.setPointerCapture(event.pointerId) }
    else edit.onPoint(point)
  }
  return <div ref={wrap} className={`video-stage ${compact ? 'video-compact' : ''} ${frame?.pairs.some(item => item.risk === 'CRITICAL') ? 'video-critical' : ''}`} data-testid="video-stage">
    {replay && source?.url ? <video ref={video} src={source.replay_url || source.url} poster={poster} muted playsInline preload="auto"
      onPlay={() => browserReplay?.onPlayback(true)} onPause={() => browserReplay?.onPlayback(false)}
      onEnded={() => browserReplay?.onPlayback(false)}
      onLoadedMetadata={event => {
        if (browserReplay) {browserReplay.onReady?.(event.currentTarget);return}
        event.currentTarget.currentTime = frame?.timestamp || 0
        if (status.state === 'running') void event.currentTarget.play().catch(() => {})
      }} /> : syntheticPreview ? null :
      feed ? <img draggable={false} src={feed} alt={t('stream')} onLoad={event => {
        const element = event.currentTarget
        if (!frame && element.naturalHeight) setAspect(element.naturalWidth / element.naturalHeight)
      }} /> : <div className="video-empty"><Camera size={34} /><span>{t('noFrame')}</span></div>}
    <canvas ref={canvas} data-testid="overlay-canvas" aria-label={edit ? t(edit.kind === 'polygon' ? 'zoneHelp' : edit.kind === 'points' ? 'pointHelp' : 'lineHelp') : t('overlays')}
      className={edit ? 'canvas-edit' : 'canvas-read'} onPointerDown={pointerDown}
      onPointerMove={event => {
        if (activeDrag.current !== undefined && edit) {
          const point = relative(event, true)
          if (point) edit.onPoint(point, activeDrag.current)
        }
      }}
      onPointerUp={() => { activeDrag.current = undefined }}
      onPointerCancel={() => { activeDrag.current = undefined }} />
    {frame && <div className="video-label" style={{left: bounds.left + 12, top: bounds.top + 12}}>
      <i className={status.state === 'running' ? 'dot dot-on' : 'dot'} />{modeKey[frame.mode] ? t(modeKey[frame.mode]) : frame.mode}
    </div>}
    {frame && <div className="video-time">{seconds(frame.timestamp)} <span>·</span> F{frame.frame_index}</div>}
    {edit && <span className="canvas-cue"><Crosshair size={14} />{t(edit.kind === 'polygon' ? 'vertices' : edit.kind === 'points' ? 'point' : 'lines')}</span>}
  </div>
}
