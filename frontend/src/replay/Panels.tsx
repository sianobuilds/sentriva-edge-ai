import { useEffect,useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bar,BarChart,CartesianGrid,Legend,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts'
import { Empty,Field,Metric,Panel,Risk,count,megabytes } from '../components/Primitives'
import type { Config,Frame } from '../types'
import { eventTypes } from '../types'
import { riskRank,type Analysis } from './engine'
import type { Catalog,Reports,Source } from './session'

export function SourcePicker({sources,selected,choose}: {sources:Source[];selected:string;choose:(id:string)=>void}) {
  const {t}=useTranslation()
  return <Field label={t('publicSource')}><select aria-label={t('publicSource')} value={selected} onChange={event=>choose(event.target.value)}>
    <optgroup label={t('replayMode')}>{sources.filter(source=>!source.synthetic).map(source=>
      <option key={source.id} value={source.id}>DVIDS 946396 · {source.id.toUpperCase()}</option>)}</optgroup>
    <optgroup label={t('syntheticMode')}>{sources.filter(source=>source.synthetic).map(source=>
      <option key={source.id} value={source.id}>{t('publicScenario_'+source.id)}</option>)}</optgroup>
  </select></Field>
}

export function Objects({frame}: {frame:Frame|null}) {
  const {t}=useTranslation()
  const tracks=frame?.tracks.filter(track=>track.tracking_status!=='OCCLUDED') || []
  return <Panel title={t('publicObjects')}><div className="panel-body tile-grid">
    <Metric label={t('people')} value={tracks.filter(track=>track.class_id===0).length}/>
    <Metric label={t('vehicles')} value={tracks.filter(track=>track.class_id===1).length}/>
  </div>{tracks.length?tracks.map(track=>{
    const pair=frame?.pairs.filter(p=>p.person===track.track_id||p.forklift===track.track_id)
      .sort((a,b)=>riskRank(b.risk)-riskRank(a.risk))[0]
    return <div className="signal" key={track.track_id}>
      <div><strong>{track.class_name} #{track.track_id}</strong><small>{count(track.confidence*100,1)}% · {t(track.tracking_status)}</small></div>
      {pair && <Risk severity={pair.risk}/>}
    </div>
  }):<Empty>{t('noFrame')}</Empty>}</Panel>
}

export function RuleStates({states}: {states:Analysis['states'][number]}) {
  const {t}=useTranslation()
  return <Panel title={t('publicRuleState')}>{eventTypes.map(type=>{
    const matching=states.filter(entry=>entry.candidate.type===type)
    return <div className="signal" key={type}><strong>{t(type)}</strong>
      <span className="tag">{matching.length ? [...new Set(matching.map(entry=>entry.state))].join(' · ') : 'IDLE'}</span></div>
  })}</Panel>
}

export function CollisionSettings({config,save}: {config:Config;save:(next:Config)=>void}) {
  const {t}=useTranslation()
  const [draft,setDraft]=useState(config.collision)
  useEffect(()=>setDraft(config.collision),[config])
  const fields=[['horizon','horizon',.25,15],['safe_distance','safeDistance',.1,12],['relative_envelope','relativeEnvelope',.01,.5],
    ['warning_time','warningTime',.05,15],['critical_time','criticalTime',.05,15],['tracking_threshold','trackingThreshold',0,1]] as const
  const valid=fields.every(([key,,min,max])=>draft[key]>=min && draft[key]<=max) &&
    draft.critical_time<=draft.warning_time && draft.warning_time<=draft.horizon
  return <Panel title={t('collision')}><div className="panel-body form-stack">
    <div className="form-two">{fields.map(([key,label,min,max])=><Field key={key} label={t(label)}>
      <input type="number" value={draft[key]} min={min} max={max} step=".01" onChange={event=>setDraft({...draft,[key]:event.target.valueAsNumber})}/>
    </Field>)}</div>
    {!valid && <small>{t('publicInvalidRule')}</small>}
    <button className="button primary" disabled={!valid || JSON.stringify(draft)===JSON.stringify(config.collision)}
      onClick={()=>save({...config,collision:draft})}>{t('save')}</button>
  </div></Panel>
}

export function Research({catalog,reports,onViewSample}: {catalog:Catalog;reports:Reports;onViewSample:()=>void}) {
  const {t}=useTranslation()
  const [className,setClassName]=useState('Person')
  const [modelName,setModelName]=useState('fp32')
  const rows=Object.entries(reports.evaluation.models).flatMap(([model,data])=>Object.entries(data.classes)
    .map(([label,metrics])=>({model,label,metrics})))
  const model=reports.evaluation.models[modelName]
  const curve=model?.classes[className]?.curve||[]
  const distribution=Object.entries(catalog.splits).map(([split,data])=>({split,Person:data.Person,Forklift:data.Forklift}))
  const sizeData=reports.benchmarks.map(item=>({model:item.model.toUpperCase(),MB:item.size_bytes/1048576}))
  const latencyData=reports.benchmarks.map(item=>({model:item.model.toUpperCase(),'Mean ms':item.mean_ms}))
  return <>
    <div className="two-panels">
      <Panel title={t('dataset')}><div className="table-wrap"><table>
        <thead><tr><th>Split</th><th>{t('publicImages')}</th><th>Person</th><th>Forklift</th></tr></thead>
        <tbody>{Object.entries(catalog.splits).map(([split,data])=><tr key={split}><th>{split}</th>
          <td>{count(data.images)}</td><td>{count(data.Person)}</td><td>{count(data.Forklift)}</td></tr>)}</tbody></table></div>
        <div className="chart"><ResponsiveContainer width="100%" height={190}><BarChart data={distribution}>
          <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="split" stroke="#91a1b5"/><YAxis stroke="#91a1b5"/>
          <Tooltip contentStyle={{background:'#111b28',borderColor:'#253447'}}/><Legend/>
          <Bar dataKey="Person" fill="#24B8D3"/><Bar dataKey="Forklift" fill="#E9A83C"/>
        </BarChart></ResponsiveContainer></div><p className="panel-note">{t('publicDatasetCounts')}</p>
      </Panel>
      <Panel title={t('publicTrainingLoss')}><div className="panel-body">
        <p className="subtle">{catalog.registry.architecture} · {catalog.training.epochs.length} epochs · CPU · batch {catalog.training.batch} · seed {catalog.training.seed}</p>
        <p className="subtle">{t('publicTrainingSubset')} {catalog.training.training_images} / {catalog.training.validation_images}</p>
        <ResponsiveContainer width="100%" height={200}><LineChart data={catalog.training.epochs}>
          <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="epoch" stroke="#91a1b5"/><YAxis stroke="#91a1b5"/>
          <Tooltip contentStyle={{background:'#111b28',borderColor:'#253447'}}/><Legend/>
          <Line dataKey="train_loss" name="Train loss" stroke="#24B8D3" dot={false} isAnimationActive={false}/>
          <Line dataKey="validation_loss" name="Validation loss" stroke="#E9A83C" dot={false} isAnimationActive={false}/>
        </LineChart></ResponsiveContainer>
      </div></Panel>
    </div>
    <div className="two-panels">
      <Panel title={t('precisionRecall')}><div className="panel-body form-two">
        <Field label={t('classes')}><select value={className} onChange={event=>setClassName(event.target.value)}>
          {['Person','Forklift'].map(value=><option key={value}>{value}</option>)}</select></Field>
        <Field label={t('model')}><select value={modelName} onChange={event=>setModelName(event.target.value)}>
          {Object.keys(reports.evaluation.models).map(value=><option key={value}>{value}</option>)}</select></Field>
      </div><div className="chart"><ResponsiveContainer width="100%" height={245}><LineChart data={curve}>
        <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis type="number" dataKey="recall" domain={[0,1]} tickFormatter={x=>(x*100).toFixed(0)+'%'} stroke="#91a1b5"/>
        <YAxis type="number" dataKey="precision" domain={[0,1]} tickFormatter={x=>(x*100).toFixed(0)+'%'} stroke="#91a1b5"/>
        <Tooltip formatter={value=>`${count(Number(value)*100,2)} %`} contentStyle={{background:'#111b28',borderColor:'#253447'}}/>
        <Line dataKey="precision" name={`${modelName.toUpperCase()} · ${className}`} stroke="#24B8D3" dot={false} isAnimationActive={false}/>
      </LineChart></ResponsiveContainer></div></Panel>
      <Panel title={t('publicMeasuredComparison')}><div className="two-panels chart-pair">
        <div className="chart"><small>{t('size')}</small><ResponsiveContainer width="100%" height={190}><BarChart data={sizeData}>
          <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="model" stroke="#91a1b5"/><YAxis stroke="#91a1b5"/>
          <Tooltip formatter={value=>`${count(Number(value),2)} MB`} contentStyle={{background:'#111b28',borderColor:'#253447'}}/><Bar dataKey="MB" fill="#24B8D3"/>
        </BarChart></ResponsiveContainer></div><div className="chart"><small>{t('average')}</small><ResponsiveContainer width="100%" height={190}><BarChart data={latencyData}>
          <CartesianGrid stroke="#253447" strokeDasharray="3 3"/><XAxis dataKey="model" stroke="#91a1b5"/><YAxis stroke="#91a1b5"/>
          <Tooltip formatter={value=>`${count(Number(value),2)} ms`} contentStyle={{background:'#111b28',borderColor:'#253447'}}/><Bar dataKey="Mean ms" fill="#E9A83C"/>
        </BarChart></ResponsiveContainer></div>
      </div><p className="panel-note">{t('publicBenchScope')} · P50/P95 {reports.benchmarks.map(item=>`${item.model.toUpperCase()} ${count(item.p50_ms,1)}/${count(item.p95_ms,1)} ms`).join(' · ')}</p></Panel>
    </div>
    <div className="workbench wide-side">
      <Panel title={t('publicClassReport')}><div className="table-wrap"><table><thead><tr>
        <th>{t('model')}</th><th>{t('classes')}</th><th>Precision</th><th>Recall</th><th>AP50</th><th title="IoU 0.50–0.95">AP</th>
      </tr></thead><tbody>{rows.map(({model,label,metrics})=><tr key={model+label}><th>{model.toUpperCase()}</th><td>{label}</td>
        {[metrics.precision,metrics.recall,metrics.ap50,metrics.map50_95].map((value,i)=><td key={i}>{count(value*100,2)} %</td>)}
      </tr>)}</tbody></table></div><p className="panel-note">AP = AP50–95 · mAP50–95 = {t('publicMacro')}</p></Panel>
      <Panel title={t('publicSample')}>
        <button className="sample-button" onClick={onViewSample}><img src="/replay/detection-sample.jpg" alt={t('publicSample')}/>
          <span>{t('publicViewReplay')}</span></button><p className="panel-note">{t('publicBenchScope')}</p>
      </Panel>
    </div>
    <div className="two-panels">
      <Panel title={t('confusionMatrix')}><div className="panel-body form-stack">
        {Object.entries(reports.evaluation.models).map(([name,data])=><div key={name} className="matrix-block"><strong>{name.toUpperCase()}</strong>
          <div className="table-wrap"><table><thead><tr><th>{t('publicActualPredicted')}</th>{data.confusion_labels.map(label=><th key={label}>{label}</th>)}</tr></thead>
            <tbody>{data.confusion_matrix.map((values,index)=><tr key={index}><th>{data.confusion_labels[index]}</th>{values.map((value,column)=><td className={index===column?'matrix-cell':''} key={column}>{count(value)}</td>)}</tr>)}</tbody></table></div>
        </div>)}
      </div></Panel>
      <Panel title={t('quantizationReport')}><div className="panel-body form-stack">
        <p>{t('publicQdqStatus')} · {catalog.quantization.calibration_samples} {t('publicCalibrationImages')}</p>
        <p>{t('publicExecutedInt8')}</p><p className="mono">{Object.entries(catalog.quantization.cpu_executed_ops||{}).filter(([key])=>key.startsWith('Q')).map(([op,n])=>`${op} ${n}`).join(' · ')||t('unmeasured')}</p>
        <p className="panel-note">{t('publicBenchScope')}</p>
      </div></Panel>
    </div>
  </>
}

export function ReplayDevice({reports,frameCount}: {reports:Reports|null;frameCount:number}) {
  const {t}=useTranslation()
  const cpu=reports?.benchmarks.find(item=>item.model==='fp32')
  return <div className="two-panels">
    <Panel title={t('publicTarget')}><dl className="panel-body facts">
      <dt>CPU</dt><dd>ARM</dd><dt>NPU</dt><dd>1.6 TOPS</dd><dt>{t('memory')}</dt><dd>270 MB</dd>
      <dt>{t('publicStorage')}</dt><dd>60 MB</dd><dt>{t('channels')}</dt><dd>1</dd>
    </dl></Panel>
    <Panel title={t('publicMeasuredHost')}><dl className="panel-body facts">
      {cpu&&<><dt>CPU</dt><dd>{cpu.cpu_name} · {cpu.arch}</dd><dt>OS</dt><dd>{cpu.os}</dd><dt>Runtime</dt><dd>{cpu.runtime}</dd></>}
      {reports?.benchmarks.map(model=><div className="signal" key={model.model}><dt>{model.model.toUpperCase()}</dt><dd>{megabytes(model.size_bytes)}</dd></div>)}
      <dt>{t('publicFrames')}</dt><dd>{frameCount}</dd>
    </dl></Panel>
    <Panel title={t('publicAdapter')}>
      {[
        ['publicVideoAdapter','publicVideoStatus'],['publicInferenceAdapter','publicInferenceStatus'],
        ['publicConversion','publicConversionStatus'],['publicSignalAdapter','publicSignalStatus'],
        ['publicPackaging','publicPackagingStatus'],['publicDeviceDeployment','publicPendingSdk'],
      ].map(([name,status])=><div className="signal" key={name}><strong>{t(name)}</strong><span className="tag">{t(status)}</span></div>)}
      <p className="panel-note">{t('publicPendingSdk')}</p>
    </Panel>
  </div>
}
