import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AudioLines, Maximize, Play, RotateCcw } from 'lucide-react'
import { ActiveEvents } from '../components/ActiveEvents'
import { Field, Notice, Panel, Risk } from '../components/Primitives'
import { VideoStage } from '../components/VideoStage'
import { useAction } from '../features/useAction'
import type { Runtime } from '../hooks/runtime'
import { api, json } from '../stores/api'
import type { Severity, Status } from '../types'

const priority: Severity[] = ['CRITICAL','WARNING','CAUTION','NORMAL','UNKNOWN']
export function Demo({r}: {r: Runtime}) {
  const {t} = useTranslation()
  const [scenario, setScenario] = useState('collision')
  const [loop, setLoop] = useState(false)
  const full = useRef<HTMLDivElement>(null)
  const a = useAction()
  const frame = r.frame?.mode === 'SYNTHETIC SCENARIO TEST' ? r.frame : null
  const events = r.events.filter(event => event.test_data && event.run_id === r.status.run_id)
  const risk = priority.find(level => frame?.pairs.some(pair => pair.risk === level) ||
    events.some(event => event.state === 'ACTIVE' && event.severity === level)) || 'UNKNOWN'
  const start = () => void a.run(async () => {
    r.setStatus(await api<Status>('/api/demo/start', json('POST',{scenario_id:scenario, loop, apply_preset:true})))
    await r.refreshConfig()
  })
  return <>
    <Notice message={a.message} error={a.failed}/>
    <div className="workbench"><div ref={full} className="fullscreen-body workbench-main demo-full">
      <Panel title={<><AudioLines size={17}/>{t('syntheticMode')}</>} action={<Risk severity={risk}/>}>
        <VideoStage frame={frame} status={r.status} zones={r.config?.zones} lines={r.config?.lines}/>
        <p className="panel-note">{t('demoNotice')}</p>
      </Panel>
    </div>
    <div className="sidebar">
      <Panel title={t('scenario')}><div className="panel-body form-stack">
        <Field label={t('scenario')}><select value={scenario} onChange={event => setScenario(event.target.value)}>
          {r.scenarios.map(item => <option key={item.id} value={item.id}>{t(`${item.id}Scenario`)}</option>)}
        </select></Field>
        <label className="check-row"><input type="checkbox" checked={loop} onChange={event => setLoop(event.target.checked)}/>{t('loop')}</label>
        <button className="button primary" onClick={start} disabled={a.busy || !r.scenarios.length}><Play size={15}/>{t('start')}</button>
        <button className="button secondary" onClick={() => void a.run(async () => {await full.current?.requestFullscreen()})}>
          <Maximize size={16}/>{t('fullscreen')}</button>
        <button className="button secondary" disabled={a.busy || r.status.mode !== 'SYNTHETIC SCENARIO TEST'}
          onClick={() => void a.run(async () => {
          r.setStatus(await api<Status>('/api/demo/reset',json('POST'))); await r.refreshConfig()
        })}><RotateCcw size={15}/>{t('resetDemo')}</button>
      </div></Panel>
      <ActiveEvents events={events}/>
    </div></div>
  </>
}
