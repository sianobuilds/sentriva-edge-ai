import type { api } from '../stores/api'
import type { Benchmark, CalibrationPoint, Config, Evaluation, Model, SpeedLine, Zone } from '../types'
import { defaultConfig, defaultRule, type Alert, type ReplayFrame } from './engine'
import { fitCalibration, normalized, segmentsIntersect, validPolygon } from './geometry'

export interface Source {
  id:string; model?:string; duration:number; synthetic:boolean; config?:Config; file:string
}
export interface NativeEvent {
  id:string; type:Alert['type']; severity:Alert['severity']; state:'ACTIVE'|'CLEARED'; timestamp:number
  start_time:number; end_time:number|null; track_ids:number[]; zone_id:string; confidence:number; details:Record<string,unknown>
}
export interface Tracks {frames:ReplayFrame[]; nativeEvents:NativeEvent[]}
interface Training {
  device:string; batch:number; seed:number; training_images:number; validation_images:number
  epochs:{epoch:number;train_loss:number;validation_loss:number;learning_rate:number}[]
}
export interface Catalog {
  sources:Source[]
  splits:Record<string,{images:number;Person:number;Forklift:number}>
  training:Training
  registry:Pick<Model,'architecture'|'input'|'parameters'|'classes'|'dataset'|'epoch'|'training_status'>
  quantization:{cpu_executed_ops?:Record<string,number>;calibration_samples:number}
}
export interface Reports {evaluation:Evaluation; benchmarks:Benchmark[]}
const storagePrefix='sentriva-interactive-v1-'

export function load<T>(key:string, initial:T):T {
  try {const data=localStorage.getItem(storagePrefix+key);return data ? JSON.parse(data) : initial}
  catch {return initial}
}
export function save(key:string,value:unknown) {
  try {localStorage.setItem(storagePrefix+key,JSON.stringify(value))} catch { /* Storage may be disabled. */ }
}
export async function asset<T>(name:string,signal?:AbortSignal):Promise<T> {
  const response=await fetch('/replay/'+name,{signal})
  if(!response.ok) throw new Error(response.statusText)
  return response.json()
}
let videoPromise:Promise<Blob>|undefined
export function replayVideo() {
  videoPromise ??= fetch('/replay/clip.webm').then(response=>{
    if (!response.ok) throw new Error(response.statusText)
    return response.blob()
  }).catch(error=>{videoPromise=undefined;throw error})
  return videoPromise
}

export function zonePresets():Zone[] {
  return [
    {id:'pedestrian',name:'P · Walkway',type:'PEDESTRIAN_ZONE',color:'#24B8D3',enabled:true,vertices:[[.03,.72],[.32,.72],[.32,.92],[.03,.92]]},
    {id:'forklift',name:'F · Vehicle lane',type:'FORKLIFT_ZONE',color:'#E9A83C',enabled:true,vertices:[[.55,.72],[.92,.72],[.92,.91],[.55,.91]]},
    {id:'loading',name:'L · Loading',type:'LOADING_ZONE',color:'#AF96F4',enabled:true,vertices:[[.38,.56],[.68,.56],[.68,.77],[.38,.77]]},
  ]
}
export const defaults=(source:Source):Config=>{
  if(!source.config)return {...defaultConfig,zones:zonePresets()}
  const supplied=source.config
  return {...defaultConfig,...supplied,collision:{...defaultConfig.collision,...supplied.collision},
    zones:supplied.zones||[],calibration:supplied.calibration||[],
    lines:(supplied.lines||[]).map(line=>Object.assign({direction:'A_TO_B' as const,min_time:.15,max_time:10,enabled:true},line)),
    rules:{...defaultConfig.rules,...supplied.rules}}
}
export const profileKey=(source:Source)=>source.synthetic?source.id:'logistics'

function verifyLine(line:SpeedLine) {
  const endpoints=[...line.a,...line.b]
  return line.name.trim() && line.a.length===2 && line.b.length===2 && endpoints.every(normalized) &&
    [line.distance,line.limit,line.min_time,line.max_time].every(Number.isFinite) &&
    line.distance>0 && line.distance<=100 && line.limit>0 && line.limit<=80 &&
    line.min_time>=.04 && line.max_time<=120 && line.min_time<line.max_time &&
    [...[line.a,line.b]].every(([a,b])=>a[0]!==b[0] || a[1]!==b[1]) &&
    !segmentsIntersect(line.a[0],line.a[1],line.b[0],line.b[1])
}

export function requestAdapter(config:Config, reports:Reports|null, versions:{revision:number;created_at:string}[],
  commit:(config:Config)=>Config, message:(key:string)=>string):typeof api {
  return async <T,>(path:string, options?:RequestInit):Promise<T> => {
    const body=typeof options?.body==='string'?JSON.parse(options.body):null
    let result:unknown
    if(path==='/api/benchmarks') result={items:reports?.benchmarks || [],state:'idle'}
    else if(path==='/api/configuration/history') result=versions
    else if(path==='/api/configuration/reset?rules_only=true') {
      result=commit({...config, collision:defaultConfig.collision,
        rules:Object.fromEntries(Object.keys(config.rules).map(key=>[key,{...defaultRule}])) as Config['rules']})
    } else if(path==='/api/configuration' && options?.method==='POST') {
      const collision=body.collision as Config['collision']
      const finite=(x:number,min:number,max:number)=>Number.isFinite(x)&&x>=min&&x<=max
      if (!finite(collision.horizon,.25,15) || !finite(collision.safe_distance,.1,12) || !finite(collision.relative_envelope,.01,.5) ||
          !finite(collision.critical_time,.05,collision.warning_time) || !finite(collision.warning_time,.05,collision.horizon) ||
          !finite(collision.tracking_threshold,0,1) ||
          (Object.values(body.rules) as Config['rules'][keyof Config['rules']][]).some(rule=>
            !finite(rule.confidence,0,1) || !finite(rule.sensitivity,0,1) || !finite(rule.enter,0,30) ||
            !finite(rule.release,0,30) || !finite(rule.cooldown,0,300) || !finite(rule.retention_days,1,365))) throw new Error(message('publicInvalidRule'))
      result=commit({...config,collision,rules:body.rules})
    } else if(path.startsWith('/api/calibration')) {
      const points=body.points as CalibrationPoint[]
      const {project:_project,unproject:_unproject,...fit}=fitCalibration(points)
      if(path.endsWith('/validate')) result=fit
      else if(points.length && !fit.valid) throw new Error(message(fit.reason))
      else result=commit({...config,calibration:points})
    } else if(path.startsWith('/api/zones')) {
      const id=path.split('/')[3]
      if(options?.method==='DELETE') result=commit({...config,zones:config.zones.filter(item=>item.id!==id)})
      else {
        const zone=body as Zone
        if(!validPolygon(zone.vertices) || !zone.name.trim() || !/^#[0-9a-f]{6}$/i.test(zone.color) ||
          (config.zones.length>=24 && !config.zones.some(z=>z.id===zone.id))) throw new Error(message('publicInvalidZone'))
        result=commit({...config,zones:[...config.zones.filter(z=>z.id!==zone.id),zone]})
      }
    } else if(path.startsWith('/api/speed/lines')) {
      const id=path.split('/')[4]
      if(options?.method==='DELETE') result=commit({...config,lines:config.lines.filter(line=>line.id!==id)})
      else {
        const line=body as SpeedLine
        if(!verifyLine(line) || (config.lines.length>=12 && !config.lines.some(item=>item.id===line.id))) throw new Error(message('publicInvalidLine'))
        result=commit({...config,lines:[...config.lines.filter(item=>item.id!==line.id),line]})
      }
    } else throw new Error(message('publicUnavailable'))
    return result as T
  }
}

export function recordedAlerts(source:Source, rows:NativeEvent[]):Alert[] {
  const end=new Map(rows.filter(event=>event.state==='CLEARED').map(event=>[event.id,event.end_time]))
  return rows.filter(event=>event.state==='ACTIVE').map(event=>({
    id:`${source.id}/native/${event.id}`,key:event.id,type:event.type,source:source.id,
    provenance:source.synthetic?'nativeSynthetic':'recorded',tracks:event.track_ids,zone:event.zone_id,
    details:event.details,confidence:event.confidence,severity:event.severity,
    start:event.start_time,confirmed:event.timestamp,end:end.get(event.id) ?? null,
    revision:0,snapshot:true,retention:365,
  }))
}
