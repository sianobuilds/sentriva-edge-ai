import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { History, RotateCcw, Save, SlidersHorizontal } from 'lucide-react'
import { Empty, Field, Notice, Panel, Risk } from '../components/Primitives'
import { useAction } from '../features/useAction'
import type { Runtime } from '../hooks/runtime'
import { api, json } from '../stores/api'
import { eventTypes } from '../types'
import type { Config, EventType } from '../types'

export function Rules({r}: {r: Runtime}) {
  const {t} = useTranslation()
  const request = r.request || api
  const [draft, setDraft] = useState<Config | null>(r.config)
  const [selection, setSelection] = useState<EventType>(eventTypes[0])
  const [versions, setVersions] = useState<{revision: number; created_at: string}[]>([])
  const a = useAction()
  const loadVersions = () => request<typeof versions>('/api/configuration/history').then(setVersions)
  useEffect(() => { setDraft(r.config); void loadVersions().catch(() => {}) }, [r.config])
  if (!draft) return <Empty>{t('ready')}</Empty>
  const rule = draft.rules[selection]
  const change = (values: Partial<typeof rule>) => setDraft({...draft, rules: {...draft.rules, [selection]: {...rule, ...values}}})
  const ruleFields = [['sensitivity','sensitivity',.01,0,1], ['confidence','confidence',.01,0,1],
    ['enter','enter',.05,0,30], ['release','release',.05,0,30], ['cooldown','cooldown',.1,0,300],
    ['retention_days','retention',1,1,365]] as const
  const collisionFields = [['horizon','horizon'], ['safe_distance','safeDistance'], ['relative_envelope','relativeEnvelope'],
    ['warning_time','warningTime'], ['critical_time','criticalTime'], ['tracking_threshold','trackingThreshold']] as const
  const busy = a.busy || JSON.stringify(r.config) === JSON.stringify(draft)
  return <>
    <Notice message={a.message} error={a.failed}/>
    <div className="workbench wide-side">
      <div className="workbench-main">
        <Panel title={<><SlidersHorizontal size={17}/>{t(selection)}</>}>
          <div className="panel-body form-stack roomy">
            <label className="check-row"><input type="checkbox" checked={rule.enabled} onChange={event => change({enabled: event.target.checked})}/>{t('enabled')}</label>
            <div className="form-three">{ruleFields.map(([field,label,step,min,max]) => <Field label={t(label)} key={field}>
              <input type="number" min={min} max={max} step={step} value={rule[field]} onChange={event => change({[field]: +event.target.value})}/>
            </Field>)}</div>
            {selection === 'COLLISION_RISK' && <Field label={t('riskThreshold')}><select value={rule.risk_threshold}
              onChange={event => change({risk_threshold: event.target.value as typeof rule.risk_threshold})}>
              {['CAUTION','WARNING','CRITICAL'].map(key => <option key={key}>{key}</option>)}</select></Field>}
            {r.publicAnalytics && selection !== 'COLLISION_RISK' && <Field label={t('severity')}><select value={rule.alert_grade || 'WARNING'}
              onChange={event => change({alert_grade:event.target.value as typeof rule.alert_grade})}>
              {['CAUTION','WARNING','CRITICAL'].map(key => <option key={key} value={key}>{t(key)}</option>)}</select></Field>}
            <label className="check-row"><input type="checkbox" checked={rule.snapshot} onChange={event => change({snapshot: event.target.checked})}/>{t('snapshot')}</label>
          </div>
        </Panel>
        {selection === 'COLLISION_RISK' && <Panel title={t('collision')}><div className="panel-body form-three">
          {collisionFields.map(([field,label]) => <Field label={t(label)} key={field}>
            <input type="number" min="0" step=".01" value={draft.collision[field]} onChange={event => setDraft({...draft, collision:{...draft.collision, [field]: +event.target.value}})}/>
          </Field>)}
          {!r.publicAnalytics && <><Field label={t('detectorThreshold')}><input type="number" min=".1" max=".99" step=".01" value={draft.detector_threshold}
            onChange={event => setDraft({...draft,detector_threshold:+event.target.value})}/></Field>
          <Field label="Forklift anchor X"><input type="number" min="0" max="1" step=".05" value={draft.forklift_anchor[0]}
            onChange={event => setDraft({...draft,forklift_anchor:[+event.target.value,draft.forklift_anchor[1]]})}/></Field>
          <Field label="Forklift anchor Y"><input type="number" min="0" max="1" step=".05" value={draft.forklift_anchor[1]}
            onChange={event => setDraft({...draft,forklift_anchor:[draft.forklift_anchor[0],+event.target.value]})}/></Field></>}
        </div></Panel>}
        <div className="button-row">
          <button className="button primary" disabled={busy} onClick={() => void a.run(async () => {
            r.setConfig(await request<Config>('/api/configuration', json('POST', draft)))
          }, t('saved'))}><Save size={16}/>{t('save')}</button>
          <button className="button secondary" disabled={a.busy} onClick={() => void a.run(async () => {
            r.setConfig(await request<Config>('/api/configuration/reset?rules_only=true', json('POST')))
          }, t('saved'))}><RotateCcw size={16}/>{t('reset')}</button>
        </div>
      </div>
      <div className="sidebar">
        <Panel title={t('rules')}>{eventTypes.map(key => <button className={`list-choice ${selection === key ? 'selected' : ''}`} key={key} onClick={() => setSelection(key)}>
          <div><strong>{t(key)}</strong><small>{t(draft.rules[key].enabled ? 'enabled' : 'disabled')}</small></div>
          <Risk severity={draft.rules[key].enabled ? 'NORMAL' : 'UNKNOWN'}/>
        </button>)}</Panel>
        <Panel title={<><History size={16}/>{t('configHistory')}</>}>
          {versions.length ? versions.slice(0,10).map(item => <div className="signal" key={item.revision}>
            <b className="mono">r{item.revision}</b><small>{new Date(item.created_at.replace(' ','T') + 'Z').toLocaleString()}</small>
          </div>) : <Empty>{t('unmeasured')}</Empty>}
        </Panel>
      </div>
    </div>
  </>
}
