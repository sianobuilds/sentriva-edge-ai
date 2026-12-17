import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Radar } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Empty, Metric, Panel, Risk, count } from '../components/Primitives'
import { VideoStage } from '../components/VideoStage'
import type { Runtime } from '../hooks/runtime'
import type { Severity } from '../types'

const scores: Record<Severity, number> = {NORMAL: 0, CAUTION: 1, WARNING: 2, CRITICAL: 3, UNKNOWN: -1}

export function Collision({r, settings}: {r: Runtime; settings?: ReactNode}) {
  const {t} = useTranslation()
  const Stage = r.Stage || VideoStage
  const [selection, setSelection] = useState('')
  const [history, setHistory] = useState<{time: number; level: number; key: string}[]>([])
  const pairs = [...(r.frame?.pairs || [])].sort((a,b) => scores[b.risk] - scores[a.risk] || (a.ttc ?? 99) - (b.ttc ?? 99))
  const selected = pairs.find(item => `${item.person}:${item.forklift}` === selection) || pairs[0]
  useEffect(() => {
    if (!r.frame || !selected) return
    const point = {time: r.frame.timestamp, level: scores[selected.risk], key: `${r.frame.run_id}:${selected.person}:${selected.forklift}`}
    setHistory(previous => previous.at(-1)?.time === point.time && previous.at(-1)?.key === point.key ? previous :
      [...previous.filter(p => p.key === point.key && p.time < point.time), point].slice(-80))
  }, [r.frame, selected?.person, selected?.forklift, selected?.risk])
  const source = r.videos.find(item => item.id === r.frame?.source_id) || r.videos[0]
  return <div className="workbench">
    <div className="workbench-main">
      <Panel title={<><Radar size={16}/>{t('forecast')}</>} action={<span className="tag">{t(selected?.unit === 'm' ? 'mapped' : 'relative')}</span>}>
        <Stage frame={r.frame} status={r.status} source={source} zones={r.config?.zones} lines={r.config?.lines}
          selectedPair={selected && `${selected.person}:${selected.forklift}`}/>
      </Panel>
      <Panel title={t('riskTrend')}>
        {history.length < 2 ? <Empty>{t('unmeasured')}</Empty> : <div className="chart">
          <ResponsiveContainer width="100%" height={210}><LineChart data={history} margin={{top: 12, right: 24, left: 0, bottom: 8}}>
            <CartesianGrid stroke="#253447" strokeDasharray="3 3"/>
            <XAxis dataKey="time" tickFormatter={value => `${count(value,1)}s`} stroke="#91A1B5"/>
            <YAxis domain={[-1,3]} ticks={[-1,0,1,2,3]} width={80} stroke="#91A1B5"
              tickFormatter={value => t(Object.keys(scores).find(key => scores[key as Severity] === value) || 'UNKNOWN')}/>
            <Tooltip contentStyle={{background: '#111b28',borderColor:'#253447'}}/>
            <Line dataKey="level" stroke="#24B8D3" type="stepAfter" dot={false} isAnimationActive={false}/>
          </LineChart></ResponsiveContainer></div>}
      </Panel>
    </div>
    <div className="sidebar">
      {settings}
      <Panel title={t('pairs')}>
        {!pairs.length && <Empty>{t('noPairs')}</Empty>}
        {pairs.slice(0, 20).map(pair => <button key={`${pair.person}:${pair.forklift}`}
          className={`list-choice ${selected === pair ? 'selected' : ''}`} onClick={() => setSelection(`${pair.person}:${pair.forklift}`)}>
          <div><strong>Person #{pair.person} · Forklift #{pair.forklift}</strong><small>CPA {count(pair.cpa_distance,2)} {pair.unit === 'm' ? 'm' : ''}</small></div><Risk severity={pair.risk}/>
        </button>)}
      </Panel>
      {selected && <Panel title={t('explain')}><div className="panel-body form-stack">
        <Risk severity={selected.risk}/><b>{t(selected.reason)}</b>
        <div className="tile-grid">
          <Metric label={t('distance')} value={count(selected.distance,2)} unit={selected.unit === 'm' ? 'm' : undefined}/>
          <Metric label="TTC" value={count(selected.ttc,2)} unit="s"/>
          <Metric label="CPA" value={count(selected.cpa_distance,2)} unit={selected.unit === 'm' ? 'm' : undefined}/>
          <Metric label="TCPA" value={count(selected.cpa_time,2)} unit="s"/>
        </div>
        <span className="mono subtle">{t('relativeVelocity')} {selected.relative_velocity.map(value => count(value,2)).join(', ')} {selected.unit === 'm' ? 'm/s' : '/s'}</span>
        {r.publicAnalytics && r.config && <span className="mono subtle">Safety envelope {count(selected.unit === 'm' ? r.config.collision.safe_distance : r.config.collision.relative_envelope,2)} {selected.unit === 'm' ? 'm' : t('relative')}</span>}
      </div></Panel>}
    </div>
  </div>
}
