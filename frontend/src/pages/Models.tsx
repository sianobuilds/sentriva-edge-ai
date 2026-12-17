import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, BarChart3, Play, RefreshCw } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Empty, Field, Notice, Panel, count, megabytes } from '../components/Primitives'
import { useAction } from '../features/useAction'
import type { Runtime } from '../hooks/runtime'
import { api, json } from '../stores/api'
import type { BenchIndex, Benchmark } from '../types'

const dotColors = ['#24B8D3','#F2B45C','#7ADEA9','#B59CF1']
const tooltip = {background: '#111b28', border: '1px solid #253447', borderRadius: 6, color:'#f0f4f8'}
const pretty = (number: number | undefined, unit = '', decimals = 2) => number == null ? '—' : count(number,decimals) + unit

export function Models({r}: {r: Runtime}) {
  const {t} = useTranslation()
  const request = r.request || api
  const [benchmark, setBenchmark] = useState<BenchIndex>({items:[],state:'idle'})
  const [token, setToken] = useState('')
  const [comparison, setComparison] = useState<'size'|'latency'|'memory'>('size')
  const a = useAction()
  const fetchBench = () => request<BenchIndex>('/api/benchmarks').then(setBenchmark)
  useEffect(() => {void a.run(fetchBench)}, [])
  useEffect(() => {
    if (benchmark.state !== 'running') return
    const timer = setInterval(() => {void fetchBench().catch(() => {})}, 1600)
    return () => clearInterval(timer)
  }, [benchmark.state])
  const models = r.modelIndex?.items || []
  const evaluation = r.modelIndex?.evaluation
  const benchFor = (id: string) => benchmark.items.find(item => item.model === id)
  const columns = (attribute: (model: typeof models[number], bench: Benchmark | undefined) => string) =>
    models.map(model => <td key={model.id}>{attribute(model,benchFor(model.id))}</td>)
  const rows: [string, (model: typeof models[number], bench: Benchmark | undefined) => string][] = [
    [t('architecture'), model => model.architecture], [t('train'), model => `${model.training_status} · E${model.epoch}`],
    [t('parameters'), model => count(model.parameters)], [t('classes'), model => model.classes.join(' · ')],
    [t('resolution'), model => model.input.join(' × ')], ['Format', model => `${model.format} · ${model.quantization}`],
    [t('dataset'), model => model.dataset], [t('size'), model => megabytes(model.size_bytes)],
    [t('average'), (_, b) => pretty(b?.mean_ms,' ms')], ['P50', (_, b) => pretty(b?.p50_ms,' ms')],
    ['P95', (_,b) => pretty(b?.p95_ms,' ms')], ['Inference FPS', (_,b) => pretty(b?.inference_fps)],
    [t('peak'), (_,b) => b ? megabytes(b.peak_rss_bytes) : '—'],
    ...(['precision','recall','f1','ap50','map50_95'] as const).map(key =>
      [{precision:'Precision',recall:'Recall',f1:'F1',ap50:'AP50',map50_95:'mAP50–95'}[key], (model: typeof models[number]) => {
        const value = evaluation?.models[model.id]?.[key]
        return pretty(value == null ? undefined : 100 * value,' %')
      }] as typeof rows[number])
  ]
  const first = benchmark.items[0]
  const pr = evaluation ? Object.entries(evaluation.models).flatMap(([model, value]) =>
    Object.entries(value.classes).map(([label, data]) => ({name:`${model.toUpperCase()} ${label}`,data:data.curve}))) : []
  const classNames = Object.keys(evaluation?.models.fp32?.classes || {})
  const classAp = classNames.map(name => ({name,...Object.fromEntries(models.map(model => [model.id, evaluation?.models[model.id]?.classes[name].ap50]))}))
  const trend = Array.from({length:Math.max(0, ...benchmark.items.map(item => item.samples))}, (_,i) => ({
    i:i + 1, ...Object.fromEntries(benchmark.items.map(item => [item.model, item.rss_bytes[i] / 1_000_000]))
  }))
  const maxLatency = Math.max(1, ...benchmark.items.flatMap(item => item.latency_ms))
  const binWidth = Math.max(1, Math.ceil(maxLatency / 12))
  const latency = Array.from({length: Math.ceil(maxLatency / binWidth)}, (_, index) => ({
    interval: `${index * binWidth}–${(index + 1) * binWidth}`,
    ...Object.fromEntries(benchmark.items.map(item => [item.model, item.latency_ms.filter(value =>
      Math.min(Math.ceil(maxLatency / binWidth) - 1, Math.floor(value / binWidth)) === index).length]))
  }))
  const matrices = evaluation ? Object.entries(evaluation.models) : []
  return <>
    <Notice message={a.message} error={a.failed}/>
    <div className="workbench wide-side">
      <div className="workbench-main">
        <Panel title={<><BarChart3 size={17}/>{t('metrics')}</>} action={evaluation &&
          <span className="tag">{evaluation.split} · {evaluation.images} images</span>}>
          {!models.length ? <Empty>{t('unmeasured')}</Empty> : <div className="table-wrap"><table>
            <thead><tr><th scope="col">{t('model')}</th>{models.map(model => <th scope="col" key={model.id}>{model.id.toUpperCase()}</th>)}</tr></thead>
            <tbody>{rows.map(([label, value]) => <tr key={label}><th>{label}</th>{columns(value)}</tr>)}
              {evaluation?.accuracy_delta != null && <tr><th>mAP50–95 Δ</th><td>—</td><td>{count(evaluation.accuracy_delta * 100,2)} pp</td></tr>}</tbody>
          </table></div>}
        </Panel>
        <Panel title={t(comparison === 'size' ? 'size' : comparison === 'latency' ? 'latency' : 'memory')} action={<div className="segmented">
          {(['size','latency','memory'] as const).map(key => <button key={key} className={comparison === key ? 'chosen' : ''} onClick={() => setComparison(key)}>{t(key)}</button>)}</div>}>
          {comparison === 'size' && models.length ? <div className="chart"><ResponsiveContainer width="100%" height={220}>
            <BarChart data={models.filter(model => model.size_bytes != null).map(model => ({name:model.id.toUpperCase(), MB:(model.size_bytes ?? 0) / 1_000_000}))}>
              <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="name" stroke="#91a1b5"/><YAxis stroke="#91a1b5"/>
              <Tooltip contentStyle={tooltip}/><Bar dataKey="MB" fill="#24B8D3" maxBarSize={118}/>
            </BarChart></ResponsiveContainer></div> : comparison === 'latency' && benchmark.items.length ? <div className="chart">
              <ResponsiveContainer width="100%" height={220}><BarChart data={latency}>
                <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="interval" stroke="#91a1b5" unit=" ms"/><YAxis stroke="#91a1b5" allowDecimals={false}/>
                <Legend/><Tooltip contentStyle={tooltip}/>{models.map((model,i) => <Bar key={model.id} dataKey={model.id} fill={dotColors[i]} maxBarSize={40}/>)}
              </BarChart></ResponsiveContainer></div> : comparison === 'memory' && trend.length ? <div className="chart">
              <ResponsiveContainer width="100%" height={220}><LineChart data={trend}>
                <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="i" stroke="#91a1b5"/><YAxis stroke="#91a1b5"/>
                <Legend/><Tooltip contentStyle={tooltip}/>{models.map((model,i) => <Line key={model.id} dataKey={model.id} stroke={dotColors[i]} dot={false} isAnimationActive={false}/>)}
              </LineChart></ResponsiveContainer></div> : <Empty>{t('unmeasured')}</Empty>}
        </Panel>
        <div className="two-panels">
          <Panel title="Precision–Recall">
            {pr.length ? <div className="chart"><ResponsiveContainer width="100%" height={225}><LineChart>
              <CartesianGrid stroke="#253447" strokeDasharray="3 3"/>
              <XAxis dataKey="recall" type="number" domain={[0,1]} stroke="#91a1b5"/>
              <YAxis domain={[0,1]} stroke="#91a1b5"/><Legend/><Tooltip contentStyle={tooltip}/>
              {pr.map((line,i) => <Line key={line.name} name={line.name} data={line.data} dataKey="precision" stroke={dotColors[i]} dot={false} isAnimationActive={false}/>)}
            </LineChart></ResponsiveContainer></div> : <Empty>{t('unmeasured')}</Empty>}
          </Panel>
          <Panel title="Class-wise AP50">
            {classAp.length ? <div className="chart"><ResponsiveContainer width="100%" height={225}><BarChart data={classAp}>
              <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="name" stroke="#91a1b5"/><YAxis domain={[0,1]} stroke="#91a1b5"/>
              <Legend/><Tooltip contentStyle={tooltip}/>{models.map((model,i) => <Bar key={model.id} dataKey={model.id} fill={dotColors[i]} maxBarSize={52}/>)}
            </BarChart></ResponsiveContainer></div> : <Empty>{t('unmeasured')}</Empty>}
          </Panel>
        </div>
      </div>
      <div className="sidebar">
        <Panel title={t('runtime')} action={<button className="icon-button" aria-label={t('refresh')} onClick={() => void a.run(fetchBench)}><RefreshCw size={16}/></button>}>
          <div className="panel-body form-stack">
            {first ? <dl className="facts"><dt>OS / CPU</dt><dd>{first.os} · {first.arch}</dd><dt>Runtime</dt><dd>{first.runtime}</dd>
              <dt>Input</dt><dd>{first.input.join(' × ')}</dd><dt>Threads</dt><dd>{first.threads}</dd><dt>Warm-up / N</dt><dd>{first.warmup} / {first.samples}</dd>
              <dt>Source resolution</dt><dd>{first.source_resolutions.join(', ')}</dd><dt>Scope</dt><dd>{first.scope}</dd></dl> : <Empty>{t('unmeasured')}</Empty>}
            {r.modelIndex?.quantization && <p className="subtle mono">QDQ · N={r.modelIndex.quantization.calibration_samples} · QLinearConv × {r.modelIndex.quantization.cpu_executed_ops?.QLinearConv ?? '—'}</p>}
            {!r.publicAnalytics && <><Field label="Admin token"><input type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)}/></Field>
            <button className="button primary" disabled={!models.some(model => model.installed) || a.busy || benchmark.state === 'running'} onClick={() => void a.run(async () => {
              const options = json('POST',{samples:64,threads:2})
              if (token) options.headers = {...options.headers, Authorization:`Bearer ${token}`}
              await request('/api/benchmarks/run',options); await fetchBench()
            })}><Play size={15}/>{t(benchmark.state === 'running' ? 'running' : 'benchmark')}</button></>}
          </div>
        </Panel>
        <Panel title={t('modelReports')}>
          {r.modelIndex?.reports?.length ? r.modelIndex.reports.map(report => <a key={report.url} className="list-choice"
            href={report.url} target="_blank" rel="noreferrer">{t(report.label)}<ArrowUpRight size={14}/></a>) :
            <Empty>{t('unmeasured')}</Empty>}
        </Panel>
        <Panel title={t('confusionMatrix')}>
          {!matrices.length ? <Empty>{t('unmeasured')}</Empty> : matrices.map(([key,value]) => <div className="panel-body matrix-block" key={key}>
            <b>{key.toUpperCase()}</b><div className="table-wrap"><table><thead><tr><th>Actual ↓</th>{value.confusion_labels.map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{value.confusion_matrix.map((row,i) => <tr key={i}><th>{value.confusion_labels[i]}</th>{row.map((entry,j) => <td key={j} className={i === j ? 'matrix-cell' : ''}>{entry}</td>)}</tr>)}</tbody></table></div>
          </div>)}
        </Panel>
      </div>
    </div>
  </>
}
