import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Crosshair, Plus, Save, Trash2, Undo2 } from 'lucide-react'
import { Empty, Field, Notice, Panel, Risk, count } from '../components/Primitives'
import { VideoStage } from '../components/VideoStage'
import { useAction } from '../features/useAction'
import type { Runtime } from '../hooks/runtime'
import { api, json } from '../stores/api'
import type { Calibration, CalibrationPoint, Config, Point, SpeedLine, SpeedReading, Zone } from '../types'

function sourceFor(r: Runtime) {
  return r.videos.find(item => item.id === r.frame?.source_id) || r.videos.find(item => item.id === 'logistics')
}

export function Zones({r}: {r: Runtime}) {
  const {t} = useTranslation()
  const Stage = r.Stage || VideoStage
  const request = r.request || api
  const existing = r.config?.zones || []
  const [draft, setDraft] = useState<Zone>()
  const [undo, setUndo] = useState<Zone[]>([])
  const a = useAction()
  const change = (next: Zone) => { if (draft) setUndo(items => [...items.slice(-30), draft]); setDraft(next) }
  const choose = (item: Zone) => {setUndo([]); setDraft(structuredClone(item))}
  const point = (value: Point, index?: number) => {
    if (!draft) return
    const vertices = [...draft.vertices]
    if (index === undefined && vertices.length < 64) vertices.push(value)
    if (index !== undefined) vertices[index] = value
    change({...draft, vertices})
  }
  return <>
    <Notice message={a.message} error={a.failed} />
    <div className="workbench">
      <Panel title={<><Crosshair size={17}/>{t('zones')}</>}>
        <Stage frame={r.frame} status={r.status} source={sourceFor(r)} zones={existing.filter(zone => zone.id !== draft?.id)}
          lines={r.config?.lines} edit={draft && {kind: 'polygon', points: draft.vertices, color: draft.color, onPoint: point}} />
        {draft && <p className="panel-note">{t('zoneHelp')}</p>}
      </Panel>
      <div className="sidebar">
        {r.resetZones && <div className="button-row">
          <button className="button secondary" onClick={() => {r.resetZones?.(false);setDraft(undefined);setUndo([])}}>{t('publicPresets')}</button>
          <button className="button secondary" onClick={() => {r.resetZones?.(true);setDraft(undefined);setUndo([])}}>{t('reset')}</button>
        </div>}
        <Panel title={t('zones')} action={<button className="icon-button" title={t('newZone')} aria-label={t('newZone')}
          onClick={() => choose({id: crypto.randomUUID(), name: '', type: 'PEDESTRIAN_ZONE', enabled: true, color: '#24B8D3', vertices: []})}><Plus size={19}/></button>}>
          {!existing.length && <Empty>{t('newZone')}</Empty>}
          {existing.map(zone => {
            const event = r.events.find(item => item.run_id === r.status.run_id && item.zone_id === zone.id && item.state === 'ACTIVE')
            return <button className={`list-choice ${draft?.id === zone.id ? 'selected' : ''}`} key={zone.id} onClick={() => choose(zone)}>
              <i className="dot" style={{background: zone.color}}/><div><strong>{zone.name}</strong><small>{t(zone.type)} · {t(zone.enabled ? 'enabled' : 'disabled')}</small></div>
              {event ? <Risk severity={event.severity}/> : <span className="tag">{zone.vertices.length}</span>}</button>
          })}
        </Panel>
        {draft && <Panel title={t('edit')}><div className="panel-body form-stack">
          <Field label={t('name')}><input value={draft.name} maxLength={70} onChange={event => setDraft({...draft, name: event.target.value})} /></Field>
          <Field label={t('type')}><select value={draft.type} onChange={event => change({...draft, type: event.target.value as Zone['type']})}>
            {(['PEDESTRIAN_ZONE', 'FORKLIFT_ZONE', 'LOADING_ZONE'] as const).map(type => <option key={type} value={type}>{t(type)}</option>)}
          </select></Field>
          <div className="form-two"><Field label={t('color')}><input type="color" value={draft.color} onChange={event => setDraft({...draft, color: event.target.value})}/></Field>
            <label className="check-row"><input type="checkbox" checked={draft.enabled} onChange={event => change({...draft, enabled: event.target.checked})}/>{t('enabled')}</label></div>
          <div className="button-row"><button className="button secondary" disabled={!undo.length} onClick={() => {
            setDraft(undo.at(-1)); setUndo(undo.slice(0,-1))
          }}><Undo2 size={15}/>{t('undo')}</button>
            <button className="button secondary" onClick={() => {setDraft(undefined); setUndo([])}}>{t('cancel')}</button></div>
          <div className="button-row">
            <button className="button primary" disabled={a.busy || draft.vertices.length < 3 || !draft.name.trim()} onClick={() => void a.run(async () => {
              const wasSaved = existing.some(item => item.id === draft.id)
              r.setConfig(await request<Config>(wasSaved ? `/api/zones/${draft.id}` : '/api/zones', json(wasSaved ? 'PUT' : 'POST', draft)))
              setUndo([])
            }, t('saved'))}><Save size={15}/>{t('save')}</button>
            {existing.some(item => item.id === draft.id) && <button className="button danger" aria-label={t('delete')} onClick={() => void a.run(async () => {
              r.setConfig(await request<Config>(`/api/zones/${draft.id}`, json('DELETE'))); setDraft(undefined)
            })}><Trash2 size={16}/></button>}
          </div>
        </div></Panel>}
      </div>
    </div>
  </>
}

const makeLine = (): SpeedLine => ({id: crypto.randomUUID(), name: 'A / B', a: [], b: [],
  distance: 3, limit: 6, direction: 'A_TO_B', min_time: .15, max_time: 10, verified: false, enabled: true})

export function Speed({r}: {r: Runtime}) {
  const {t} = useTranslation()
  const Stage = r.Stage || VideoStage
  const request = r.request || api
  const [mode, setMode] = useState<'calibration' | 'lines'>('calibration')
  const [points, setPoints] = useState<CalibrationPoint[]>([])
  const [line, setLine] = useState<SpeedLine>()
  const [fit, setFit] = useState<Calibration>()
  const [readings, setReadings] = useState<SpeedReading[]>([])
  const a = useAction()
  useEffect(() => { setPoints(r.config?.calibration || []); setFit(undefined) }, [r.config?.revision])
  useEffect(() => setReadings([]), [r.frame?.run_id])
  useEffect(() => {
    if (r.frame?.speed.length) setReadings(previous => {
      const next = r.frame?.speed || []
      return [...next, ...previous.filter(old => !next.some(item => item.track_id === old.track_id && item.line_id === old.line_id && item.end_time === old.end_time))].slice(0, 30)
    })
  }, [r.frame])
  const changePoint = (value: Point, index?: number) => {
    if (mode === 'calibration') {
      const edited = [...points]
      if (index === undefined && edited.length < 64) edited.push({image: value, world: [0,0]})
      if (index !== undefined) edited[index] = {...edited[index], image: value}
      setPoints(edited); setFit(undefined)
    } else if (line) {
      const endpoints = [...line.a, ...line.b]
      if (index === undefined && endpoints.length < 4) endpoints.push(value)
      if (index !== undefined) endpoints[index] = value
      setLine({...line, a: endpoints.slice(0, 2), b: endpoints.slice(2), verified: false})
    }
  }
  const groundPreview = r.frame?.tracks.filter(track => track.ground_position).slice(0, 8) || []
  if (!r.config) return <Panel title={t('calibration')}><Empty>{t('ready')}</Empty></Panel>
  return <>
    <Notice message={a.message} error={a.failed}/>
    <div className="workbench">
      <div className="workbench-main">
        <Panel title={t(mode)} action={<div className="segmented">
          <button className={mode === 'calibration' ? 'chosen' : ''} onClick={() => setMode('calibration')}>{t('calibration')}</button>
          <button className={mode === 'lines' ? 'chosen' : ''} onClick={() => setMode('lines')}>{t('lines')}</button>
        </div>}>
          <Stage frame={r.frame} status={r.status} source={sourceFor(r)} zones={r.config?.zones}
            lines={r.config?.lines.filter(item => mode !== 'lines' || item.id !== line?.id)}
            edit={mode === 'calibration' ? {kind: 'points', points: points.map(item => item.image), color: '#63e0a2', onPoint: changePoint} :
              line && {kind: 'lines', points: [...line.a,...line.b], color:'#24B8D3', onPoint: changePoint}}/>
          <p className="panel-note">{t(mode === 'calibration' ? 'pointHelp' : 'lineHelp')}</p>
        </Panel>
        <Panel title={t('speedValue')}>
          {!readings.length ? <Empty>{t('noMeasurements')}</Empty> : <div className="table-wrap">
            <table><thead><tr>{['ids','lines','speedValue','limit','from','to','verified'].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
              <tbody>{readings.map(item => <tr key={`${item.track_id}-${item.line_id}-${item.end_time}`}>
                <td>#{item.track_id}</td><td>{item.line_id}</td><td className={item.kmh > item.limit ? 'warning-text' : ''}>{count(item.kmh,1)} km/h</td>
                <td>{item.limit}</td><td>{count(item.start_time,2)} s</td><td>{count(item.end_time,2)} s</td>
                <td>{t(item.verified ? 'verified' : 'estimate')}</td></tr>)}</tbody>
            </table></div>}
        </Panel>
      </div>
      <div className="sidebar">
        {mode === 'calibration' ? <Panel title={t('calibration')} action={<span className="tag">{points.length} {t('point')}</span>}>
          <div className="panel-body form-stack">
            <span className={`risk ${(fit?.valid || r.frame?.calibration.valid) ? 'risk-normal' : 'risk-unknown'}`}><i/>{t((fit?.valid || r.frame?.calibration.valid) ? 'calibrated' : 'uncalibrated')}</span>
            {points.map((point,index) => <div className="point-row" key={index}>
              <span>{index + 1}</span>
              {point.world.map((coordinate, axis) => <input key={axis} type="number" aria-label={`${index + 1} ${axis ? 'Y' : 'X'} (m)`}
                step=".05" value={coordinate} onChange={event => {
                  setFit(undefined); setPoints(points.map((item,i) => i !== index ? item : {...item, world: item.world.map((v,j) => j === axis ? +event.target.value : v) as Point}))
                }} />)}
              <button className="icon-button" title={t('delete')} onClick={() => {setFit(undefined); setPoints(points.filter((_,i) => i !== index))}}><Trash2 size={15}/></button>
            </div>)}
            {fit && <div className="inline-result"><b>{t(fit.reason)}</b>{fit.rms != null && <span>RMS {count(fit.rms,3)} m</span>}
              {fit.matrix && <pre>{fit.matrix.map(row => row.map(v => v.toFixed(3)).join('    ')).join('\n')}</pre>}</div>}
            {groundPreview.length > 0 && <div className="inline-result"><b>{t('groundPosition')}</b>
              {groundPreview.map(track => <span key={track.track_id}>#{track.track_id} · {track.ground_position?.map(v => count(v,2)).join(', ')}</span>)}</div>}
            <button className="button secondary" disabled={a.busy || points.length < 4} onClick={() =>
              void a.run(async () => setFit(await request<Calibration>('/api/calibration/validate', json('POST', {points}))))}>{t('validate')}</button>
            <div className="button-row">
              <button className="button primary" disabled={a.busy || (points.length > 0 && points.length < 4)}
                onClick={() => void a.run(async () => r.setConfig(await request<Config>('/api/calibration', json('POST', {points}))), t('saved'))}><Save size={15}/>{t('save')}</button>
              <button className="button secondary" onClick={() => {setPoints([]); setFit(undefined)}}>{t('reset')}</button>
            </div>
          </div>
        </Panel> : <>
          <Panel title={t('lines')} action={<button className="icon-button" aria-label={t('newLine')} onClick={() => setLine(makeLine())}><Plus size={18}/></button>}>
            {r.config?.lines.map(item => <button className={`list-choice ${item.id === line?.id ? 'selected' : ''}`} key={item.id} onClick={() => setLine(structuredClone(item))}>
              <i className="dot dot-on"/><div><strong>{item.name}</strong><small>{item.limit} km/h · {item.distance} m</small></div></button>)}
            {!r.config?.lines.length && <Empty>{t('newLine')}</Empty>}
          </Panel>
          {line && <Panel title={t('edit')}><div className="panel-body form-stack">
            <Field label={t('name')}><input value={line.name} onChange={event => setLine({...line, name: event.target.value})}/></Field>
            <div className="form-two">
              <Field label={t('distance') + ' (m)'}><input type="number" min=".01" step=".1" value={line.distance} onChange={event => setLine({...line, distance: +event.target.value, verified: false})}/></Field>
              <Field label={t('limit')}><input type="number" min=".01" step=".1" value={line.limit} onChange={event => setLine({...line, limit: +event.target.value})}/></Field>
              <Field label={t('minimum')}><input type="number" min=".04" step=".01" value={line.min_time} onChange={event => setLine({...line, min_time: +event.target.value})}/></Field>
              <Field label={t('maximum')}><input type="number" min=".05" step=".1" value={line.max_time} onChange={event => setLine({...line, max_time: +event.target.value})}/></Field>
            </div>
            <Field label={t('direction')}><select value={line.direction} onChange={event => setLine({...line, direction: event.target.value as SpeedLine['direction']})}>
              <option value="A_TO_B">A → B</option><option value="B_TO_A">B → A</option><option value="BOTH">A ↔ B</option>
            </select></Field>
            <label className="check-row"><input type="checkbox" checked={line.enabled} onChange={event => setLine({...line, enabled: event.target.checked})}/>{t('enabled')}</label>
            <label className="check-row"><input type="checkbox" checked={line.verified} onChange={event => setLine({...line, verified: event.target.checked})}/>{t('verified')}</label>
            <div className="button-row"><button className="button secondary" onClick={() => setLine({...line, a: [], b: [], verified: false})}>{t('reset')}</button>
              <button className="button primary" disabled={line.a.length !== 2 || line.b.length !== 2 || a.busy} onClick={() => void a.run(async () => {
                const existing = r.config?.lines.some(item => item.id === line.id)
                r.setConfig(await request<Config>(existing ? `/api/speed/lines/${line.id}` : '/api/speed/lines', json(existing ? 'PUT' : 'POST', line)))
              }, t('saved'))}><Save size={15}/>{t('save')}</button>
              {r.config?.lines.some(item => item.id === line.id) && <button className="button danger" aria-label={t('delete')} onClick={() => void a.run(async () => {
                r.setConfig(await request<Config>(`/api/speed/lines/${line.id}`, json('DELETE'))); setLine(undefined)
              })}><Trash2 size={15}/></button>}</div>
          </div></Panel>}
        </>}
      </div>
    </div>
  </>
}
