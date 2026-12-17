import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Cpu, Download, RefreshCw, RotateCcw, Upload } from 'lucide-react'
import { Empty, Field, Notice, Panel, count, megabytes } from '../components/Primitives'
import { useAction } from '../features/useAction'
import type { Runtime } from '../hooks/runtime'
import { api, downloadJson, json } from '../stores/api'
import type { Config, Status } from '../types'

export function Device({r}: {r: Runtime}) {
  const {t} = useTranslation()
  const [logs,setLogs] = useState<{level:string;message:string;created_at:string}[]>([])
  const [token,setToken] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const a = useAction()
  const diagnostics = async () => setLogs((await api<{logs:typeof logs}>('/api/system/diagnostics')).logs)
  useEffect(() => {void diagnostics().catch(() => {})}, [])
  const system = r.system
  const fields = system ? [['OS',system.os], [t('architecture'),system.architecture], [t('cpu'),count(system.cpu_percent,1) + ' %'],
    [t('memory'),`${megabytes(system.memory_used_bytes)} / ${megabytes(system.memory_total_bytes)}`], ['Portal RSS',megabytes(system.rss_bytes)],
    ['Native RSS',megabytes(system.native_process?.rss_bytes)], [t('model'),t(system.model_loaded ? 'enabled' : 'disabled')],
    [t('backend'),system.backend || '—'], ['App',system.version], [t('uptime'),count(system.uptime_seconds) + ' s'],
    ['Active video channel',count(system.channels)]] : []
  const target = system?.target
  return <>
    <Notice message={a.message} error={a.failed}/>
    <div className="workbench wide-side"><div className="workbench-main">
      <div className="two-panels">
        <Panel title={<><Cpu size={17}/>{t('runtime')}</>}>
          {!fields.length ? <Empty>{t('unmeasured')}</Empty> : <dl className="panel-body facts">{fields.map(([label,value]) =>
            <div key={label} className="fact-row"><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
        </Panel>
        <Panel title={t('target')} action={<span className="tag">{t('disconnectedDevice')}</span>}>
          <dl className="panel-body facts">
            <div className="fact-row"><dt>CPU</dt><dd>{target?.architecture || 'ARM'}</dd></div>
            <div className="fact-row"><dt>NPU</dt><dd>{target?.npu_tops || 1.6} TOPS</dd></div>
            <div className="fact-row"><dt>RAM</dt><dd>{target?.memory_mb || 270} MB</dd></div>
            <div className="fact-row"><dt>Storage</dt><dd>{target?.storage_mb || 60} MB</dd></div>
            <div className="fact-row"><dt>Video channels</dt><dd>{target?.channels || 1}</dd></div>
          </dl>
        </Panel>
      </div>
      <Panel title="SDK Integration">
        {['Video adapter','Inference adapter','Model conversion','Event signal adapter','Application packaging','Device deployment'].map(label =>
          <div className="signal" key={label}><b>{label}</b><span className="risk risk-unknown"><i/>{t('pending')}</span></div>)}
      </Panel>
      <Panel title={t('diagnostics')} action={<button className="icon-button" aria-label={t('refresh')} onClick={() => void a.run(diagnostics)}><RefreshCw size={16}/></button>}>
        {!logs.length ? <Empty>—</Empty> : logs.map((log,index) => <div className="signal mono" key={index}>
          <span>{log.created_at}</span><b>{log.level}</b><span>{log.message}</span></div>)}
      </Panel>
    </div><div className="sidebar">
      <Panel title={t('configuration')}><div className="panel-body form-stack">
        <span className="tag">{t('revision')} · {r.config?.revision ?? '—'}</span>
        <button className="button secondary" disabled={!r.config} onClick={() => downloadJson('sentriva-config.json',r.config)}>
          <Download size={16}/>{t('export')}</button>
        <input type="file" className="sr-only" accept=".json,application/json" ref={file} onChange={event => {
          const value = event.target.files?.[0]; event.target.value = ''
          if (value) void a.run(async () => {
            if (value.size > 128 * 1024) throw new Error('Configuration exceeds 128 KiB')
            const config = JSON.parse(await value.text())
            r.setConfig(await api<Config>('/api/configuration',json('POST',config)))
          }, t('saved'))
        }}/>
        <button className="button secondary" onClick={() => file.current?.click()}><Upload size={16}/>{t('import')}</button>
        <Field label={t('model')}><select aria-label={t('model')} value={r.modelIndex?.active || 'fp32'} onChange={event => {
          const model_id = event.target.value
          void a.run(async () => {await api('/api/models/activate',json('POST',{model_id})); await r.refreshModels()},t('saved'))
        }}>{r.modelIndex?.items.map(model => <option key={model.id} value={model.id} disabled={!model.installed}>{model.id.toUpperCase()}</option>)}</select></Field>
        <Field label="Admin token"><input type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)}/></Field>
        <button className="button primary" disabled={a.busy || !r.status.source_id} onClick={() => void a.run(async () => {
          const options = json('POST')
          if (token) options.headers = {...options.headers,Authorization:`Bearer ${token}`}
          r.setStatus(await api<Status>('/api/inference/restart',options))
        })}><RotateCcw size={16}/>{t('restart')}</button>
      </div></Panel>
    </div></div>
  </>
}
