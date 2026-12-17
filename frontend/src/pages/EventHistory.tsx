import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, RefreshCw, Search, X } from 'lucide-react'
import { Empty, Field, Notice, Panel, Risk, count, modeKey } from '../components/Primitives'
import { useAction } from '../features/useAction'
import type { Runtime } from '../hooks/runtime'
import { api } from '../stores/api'
import { eventTypes } from '../types'
import type { EventRecord } from '../types'

export function EventHistory({r}: {r: Runtime}) {
  const {t} = useTranslation()
  const [items, setItems] = useState<EventRecord[]>([])
  const [selection, setChosen] = useState<EventRecord>()
  const chosen = selection && (r.events.find(event => event.id === selection.id) || selection)
  const [filters, setFilters] = useState({q:'',event_type:'',severity:'',mode:'',from_date:'',to_date:''})
  const a = useAction()
  function search() {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([key,value]) => {
      if (!value) return
      if (key.endsWith('_date')) value = new Date(`${value}T${key === 'from_date' ? '00:00:00.000' : '23:59:59.999'}`).toISOString()
      query.set(key,value)
    })
    return query.toString()
  }
  const fetchRows = () => api<EventRecord[]>(`/api/events?${search()}`).then(setItems)
  useEffect(() => { const timer = setTimeout(() => void a.run(fetchRows), 210); return () => clearTimeout(timer) }, [filters, r.events])
  return <>
    <Notice message={a.message} error={a.failed}/>
    <Panel title={t('history')} action={<div className="button-row">
      <button className="icon-button" title={t('refresh')} onClick={() => void a.run(fetchRows)}><RefreshCw size={16}/></button>
      {['csv','json'].map(format => <a className="button secondary small-button" key={format} href={`/api/events/export?format=${format}&${search()}`}>
        <Download size={14}/>{format.toUpperCase()}</a>)}</div>}>
      <div className="event-filters">
        <div className="search"><Search size={16}/><input aria-label={t('search')} placeholder={t('search')} value={filters.q}
          onChange={event => setFilters({...filters,q:event.target.value})}/></div>
        <select aria-label={t('type')} value={filters.event_type} onChange={event => setFilters({...filters,event_type:event.target.value})}>
          <option value="">{t('type')} · {t('all')}</option>{eventTypes.map(key => <option value={key} key={key}>{t(key)}</option>)}</select>
        <select aria-label={t('severity')} value={filters.severity} onChange={event => setFilters({...filters,severity:event.target.value})}>
          <option value="">{t('severity')} · {t('all')}</option>{['WARNING','CRITICAL','CAUTION'].map(key => <option value={key} key={key}>{t(key)}</option>)}</select>
        <select aria-label={t('mode')} value={filters.mode} onChange={event => setFilters({...filters,mode:event.target.value})}>
          <option value="">{t('mode')} · {t('all')}</option>{Object.entries(modeKey).map(([key,label]) => <option value={key} key={key}>{t(label)}</option>)}</select>
        <Field label={t('from')}><input type="date" value={filters.from_date} onChange={event => setFilters({...filters,from_date:event.target.value})}/></Field>
        <Field label={t('to')}><input type="date" value={filters.to_date} onChange={event => setFilters({...filters,to_date:event.target.value})}/></Field>
      </div>
      {!items.length ? <Empty>{t('noEvents')}</Empty> : <div className="table-wrap"><table>
        <thead><tr>{['eventTime','type','severity','mode','camera','ids','zones','snapshot','eventState','duration','signal'].map(key => <th key={key}>{t(key)}</th>)}</tr></thead>
        <tbody>{items.map(event => <tr key={event.id}>
          <td><button className="link-button" onClick={() => void a.run(async () => setChosen(await api<EventRecord>(`/api/events/${event.id}`)))}>
            {new Date(event.recorded_at).toLocaleString()}</button></td><td>{t(event.type)}</td>
          <td><Risk severity={event.severity}/></td><td>{event.test_data ? t('test') : t(modeKey[event.mode])}</td><td>{event.camera_id}</td>
          <td>{event.track_ids.map(id => `#${id}`).join(' · ')}</td><td>{event.zone_id || '—'}</td>
          <td>{event.snapshot_path ? <img className="snapshot-thumb" src={event.snapshot_path} alt={t('snapshot')}/> : '—'}</td>
          <td>{t(`event_${event.state}`, {defaultValue: event.state})}</td>
          <td>{event.duration == null ? '—' : `${count(event.duration,2)} s`}</td><td>{event.signal_status}</td>
        </tr>)}</tbody></table></div>}
    </Panel>
    {chosen && <div className="modal-shade" onClick={() => setChosen(undefined)}><section className="panel modal" role="dialog"
      aria-modal="true" aria-label={t('eventDetails')} onClick={event => event.stopPropagation()}>
      <div className="panel-head"><h2>{t(chosen.type)}</h2><button className="icon-button" title={t('close')} aria-label={t('close')} onClick={() => setChosen(undefined)}><X size={19}/></button></div>
      <div className="panel-body form-stack">
        <div className="button-row"><Risk severity={chosen.severity}/>{chosen.test_data && <span className="tag">{t('test')}</span>}</div>
        {chosen.snapshot_path && <div className="snapshot-large"><img src={chosen.snapshot_path} alt={t('snapshot')}/>
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            {chosen.objects?.map(track => <g key={track.track_id} stroke={track.class_id ? '#ffc267' : '#40dbee'} fill="none">
              <rect x={track.bbox[0]} y={track.bbox[1]} width={track.bbox[2]} height={track.bbox[3]} vectorEffect="non-scaling-stroke"/>
              <polyline points={track.trail.map(point => point.join(',')).join(' ')} vectorEffect="non-scaling-stroke"/>
            </g>)}</svg></div>}
        <dl className="facts"><dt>{t('eventTime')}</dt><dd>{new Date(chosen.recorded_at).toLocaleString()}</dd>
          <dt>{t('eventState')}</dt><dd>{t(`event_${chosen.state}`, {defaultValue: chosen.state})}</dd>
          {chosen.state === 'INTERRUPTED' && <><dt>{t('eventEndTime')}</dt><dd>{t('eventEndUnknown')}</dd></>}
          <dt>{t('model')}</dt><dd>{chosen.model_version || '—'}</dd>
          <dt>{t('revision')}</dt><dd>{chosen.rule_version}</dd>
          <dt>{t('from')} / {t('to')}</dt><dd>{count(chosen.start_time,2)} s / {count(chosen.end_time,2)} s</dd></dl>
        <pre className="raw-details">{JSON.stringify(chosen.details, null, 2)}</pre>
      </div>
    </section></div>}
  </>
}
