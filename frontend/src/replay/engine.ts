import { eventTypes } from '../types'
import type { Config, EventType, Frame, Pair, Point, Rule, Severity, SpeedReading, Track } from '../types'
import { add, crossing, dot, fitCalibration, norm, pointInPolygon, scale, sub } from './geometry'

export interface ReplayTrack extends Omit<Track,'ground_position'> {image_velocity:Point}
export interface ReplayFrame extends Pick<Frame,'timestamp'|'frame_index'|'width'|'height'|'timestamp_source'> {
  tracks:ReplayTrack[]
}
export interface Candidate {
  key:string; type:EventType; severity:Severity; tracks:number[]; zone:string
  confidence:number; details:Record<string,unknown>
}
export type State = 'IDLE'|'PENDING'|'ACTIVE'|'CLEARING'|'COOLDOWN'
export type Provenance = 'recorded'|'browser'|'synthetic'|'nativeSynthetic'
export interface Alert extends Candidate {
  id:string; start:number; confirmed:number; end:number|null; revision:number
  provenance:Provenance; source:string; snapshot:boolean; retention:number
}
export interface Analysis {
  frames:Frame[]; alerts:Alert[]; states: {candidate:Candidate; state:State; since:number}[][]
}
type PreparedTrack = ReplayTrack & Track & {velocity:Point|null}
const rank: Record<Severity,number> = {UNKNOWN:-1,NORMAL:0,CAUTION:1,WARNING:2,CRITICAL:3}
export const riskRank = (value: Severity) => rank[value]

function predict(person: PreparedTrack, forklift: PreparedTrack, cfg: Config['collision'], fit: ReturnType<typeof fitCalibration>): Pair {
  const metric=Boolean(person.ground_position && forklift.ground_position)
  const a=metric ? person.ground_position! : person.image_position
  const b=metric ? forklift.ground_position! : forklift.image_position
  const r=sub(b,a)
  const result:Pair={person:person.track_id,forklift:forklift.track_id,unit:metric?'m':'relative',distance:norm(r),
    confidence:Math.min(person.confidence*person.stability,forklift.confidence*forklift.stability),
    risk:'UNKNOWN',reason:'TRACK_UNCERTAIN',cpa_distance:null,cpa_time:null,ttc:null,relative_velocity:[0,0],
    collision_image:null,person_future_image:null,forklift_future_image:null}
  if ([person,forklift].some(t=>t.tracking_status==='OCCLUDED' || t.stability<cfg.tracking_threshold || (metric && !t.velocity))) return result
  const va=metric ? person.velocity! : person.image_velocity, vb=metric ? forklift.velocity! : forklift.image_velocity
  const v=sub(vb,va), speed2=dot(v,v), approach=dot(r,v)
  const radius=metric ? cfg.safe_distance : cfg.relative_envelope, epsilon=metric ? 1e-4 : 1e-8
  const tcpa=speed2>epsilon ? Math.max(0,Math.min(cfg.horizon,-approach/speed2)) : 0
  const distance=norm(add(r,scale(v,tcpa))), clearance=dot(r,r)-radius*radius
  const discriminant=approach*approach-speed2*clearance
  let ttc:number|null=null
  if (clearance<=0) ttc=0
  else if (speed2>epsilon && approach<0 && discriminant>=0) {
    const at=(-approach-Math.sqrt(discriminant))/speed2
    if (at>=0 && at<=cfg.horizon) ttc=at
  }
  const image=(p:Point)=>metric?fit.unproject(p):p
  return {...result,relative_velocity:v,cpa_time:tcpa,cpa_distance:distance,ttc,
    risk:ttc!=null ? (ttc<=cfg.critical_time?'CRITICAL':ttc<=cfg.warning_time?'WARNING':'CAUTION') :
      approach<0 && distance<=radius*1.35 ? 'CAUTION':'NORMAL',
    reason:ttc!=null ? (clearance<=0?'ENVELOPE_OVERLAP':'PREDICTED_ENVELOPE_ENTRY') :
      approach<0 && distance<=radius*1.35?'NEAR_APPROACH':speed2<=epsilon?'PARALLEL_OR_STATIONARY':approach>=0?'SEPARATING':'CLEAR',
    collision_image:ttc==null?null:image(scale(add(add(a,b),scale(add(va,vb),ttc)),.5)),
    person_future_image:image(add(a,scale(va,cfg.horizon))),forklift_future_image:image(add(b,scale(vb,cfg.horizon)))}
}

function zoneCandidates(tracks: PreparedTrack[], zones: Config['zones']) {
  const candidates:Candidate[]=[]
  for (const zone of zones.filter(item=>item.enabled)) {
    const inside=tracks.filter(track=>track.tracking_status!=='OCCLUDED' && pointInPolygon(track.image_position,zone.vertices))
    const people=inside.filter(track=>track.class_id===0), vehicles=inside.filter(track=>track.class_id===1)
    const emit=(type:EventType, track:Track, other?:Track)=>{
      const ids=other?[track.track_id,other.track_id]:[track.track_id]
      candidates.push({type,key:[type,zone.id,...ids].join(':'),severity:'WARNING',tracks:ids,zone:zone.id,
        confidence:Math.min(track.confidence,other?.confidence ?? 1),details:{zone_name:zone.name,zone_type:zone.type,point:track.image_position}})
    }
    if (zone.type==='PEDESTRIAN_ZONE') vehicles.forEach(v=>emit('PEDESTRIAN_ZONE_INTRUSION',v))
    if (zone.type==='FORKLIFT_ZONE') people.forEach(p=>emit('FORKLIFT_ZONE_INTRUSION',p))
    if (zone.type==='LOADING_ZONE') people.forEach(p=>vehicles.forEach(v=>emit('LOADING_ZONE_CONFLICT',p,v)))
  }
  return candidates
}

type Reading = SpeedReading & {confidence:number}
type Crossing = {position:Point; time:number; first?:{index:number; at:number}; reading?:Reading}
function speeds(tracks:PreparedTrack[], lines:Config['lines'], previous:Map<string,Crossing>, ts:number, trusted:boolean) {
  const readings:Reading[]=[]
  if (!trusted || !Number.isFinite(ts)) {previous.clear();return readings}
  const seen=new Set<string>()
  for (const line of lines.filter(item=>item.enabled)) {
    for (const track of tracks.filter(t=>t.class_id===1 && t.tracking_status!=='OCCLUDED' && t.stability>=.4)) {
      const key=[line.id,track.track_id].join(':'), position=track.image_position
      const state=previous.get(key)
      seen.add(key)
      const next:Crossing={position,time:ts}
      if (state && ts>state.time && ts-state.time<=.6) {
        next.first=state.first;next.reading=state.reading
        const hits=[line.a,line.b].map(([a,b],index)=>({index,fraction:crossing(state.position,position,a,b)}))
        for (const hit of hits.filter(hit=>hit.fraction!=null).sort((a,b)=>a.fraction!-b.fraction! || a.index-b.index)) {
          const at=state.time+(ts-state.time)*hit.fraction!, first=next.first
          const starts=hit.index===0 ? line.direction!=='B_TO_A' : line.direction!=='A_TO_B'
          if (first && first.index!==hit.index && at-first.at<=line.max_time) {
            if (at-first.at>=line.min_time) next.reading={track_id:track.track_id,line_id:line.id,direction:first.index===0?'A_TO_B':'B_TO_A',
              start_time:first.at,end_time:at,kmh:3.6*line.distance/(at-first.at),limit:line.limit,verified:line.verified,confidence:track.confidence}
            next.first=undefined
          } else if (starts) next.first={index:hit.index,at}
        }
      }
      if (next.reading && ts-next.reading.end_time<=2) readings.push(next.reading)
      previous.set(key,next)
    }
  }
  for (const [key,old] of previous) if (!seen.has(key) && ts-old.time>.65) previous.delete(key)
  return readings
}

interface Entry {state:State; changed:number; candidate:Candidate; rule:Rule; alert?:Alert; cooldown?:number}
function eventStep(candidates:Candidate[], entries:Map<string,Entry>, alerts:Alert[], config:Config, ts:number, source:string, provenance:Provenance) {
  const present=new Map<string,Candidate>()
  for (const original of candidates) {
    const rule=config.rules[original.type]
    const candidate={...original,severity:original.type==='COLLISION_RISK' ? original.severity : (rule.alert_grade || original.severity)}
    const threshold=Math.max(0,Math.min(1,rule.confidence+(.65-rule.sensitivity)*.35))
    if (!rule.enabled || candidate.confidence<threshold ||
      (candidate.type==='COLLISION_RISK' && rank[candidate.severity]<rank[rule.risk_threshold])) continue
    present.set(candidate.key,candidate)
    if (!entries.has(candidate.key)) entries.set(candidate.key,{state:'IDLE',changed:ts,candidate,rule})
  }
  for (const [key,entry] of entries) {
    const candidate=present.get(key)
    if (entry.state==='COOLDOWN' && ts>=entry.cooldown!) entry.state='IDLE'
    if (entry.state==='IDLE' && candidate) {entry.state='PENDING';entry.changed=ts}
    if (entry.state==='PENDING') {
      if (!candidate) entry.state='IDLE'
      else if (ts-entry.changed+1e-8>=entry.rule.enter) {
        entry.state='ACTIVE';entry.candidate=candidate
        entry.alert={...candidate,id:[source,config.revision,candidate.key,entry.changed].join('/'),start:entry.changed,
          confirmed:ts,end:null,source,provenance,revision:config.revision,snapshot:entry.rule.snapshot,retention:entry.rule.retention_days}
        alerts.push(entry.alert)
      }
    }
    if (entry.state==='ACTIVE' && !candidate) {entry.state='CLEARING';entry.changed=ts}
    if (entry.state==='CLEARING') {
      if (candidate) entry.state='ACTIVE'
      else if (ts-entry.changed+1e-8>=entry.rule.release) {
        entry.alert!.end=ts;entry.state='COOLDOWN';entry.cooldown=ts+entry.rule.cooldown;entry.changed=ts
      }
    }
    if (entry.state==='IDLE') entries.delete(key)
  }
  return [...entries.values()].map(e=>({candidate:e.candidate,state:e.state,since:e.changed}))
}

export function analyze(input:ReplayFrame[], config:Config, source:string, synthetic=false):Analysis {
  const fit=fitCalibration(config.calibration)
  const calibration={valid:fit.valid,rms:fit.rms,reason:fit.reason,matrix:fit.matrix}
  const history=new Map<number,{point:Point; time:number; velocity:Point|null}>()
  const lines=new Map<string,Crossing>(), entries=new Map<string,Entry>(), alerts:Alert[]=[], states:Analysis['states']=[]
  const frames=input.map((frame):Frame=>{
    const ts=frame.timestamp, trusted=['VIDEO_PTS','SYNTHETIC'].includes(frame.timestamp_source)
    const tracks=frame.tracks.map((track):PreparedTrack=>{
      const ground=track.tracking_status==='OCCLUDED' ? null : fit.project(track.image_position)
      let velocity:Point|null=null
      if (ground) {
        const old=history.get(track.track_id)
        if (trusted && old && ts-old.time>=.015 && ts-old.time<=.6) {
          const raw=scale(sub(ground,old.point),1/(ts-old.time))
          velocity=old.velocity ? add(scale(old.velocity,.68),scale(raw,.32)) : raw
        }
        history.set(track.track_id,{point:ground,time:ts,velocity})
      } else history.delete(track.track_id)
      return {...track,ground_position:ground,velocity}
    })
    for (const [id,old] of history) if (ts-old.time>1) history.delete(id)
    const candidates=zoneCandidates(tracks,config.zones)
    const pairs=tracks.filter(t=>t.class_id===0).flatMap(p=>tracks.filter(t=>t.class_id===1).map(v=>predict(p,v,config.collision,fit)))
    for (const pair of pairs.filter(p=>rank[p.risk]>0)) {
      candidates.push({key:`COLLISION_RISK:${pair.person}:${pair.forklift}`,type:'COLLISION_RISK',severity:pair.risk,
        tracks:[pair.person,pair.forklift],zone:'',confidence:pair.confidence,details:{...pair}})
    }
    const readings=speeds(tracks,config.lines,lines,ts,trusted)
    for (const reading of readings.filter(r=>r.kmh>r.limit)) {
      candidates.push({key:`FORKLIFT_OVERSPEED:${reading.line_id}:${reading.track_id}`,type:'FORKLIFT_OVERSPEED',severity:'WARNING',
        tracks:[reading.track_id],zone:reading.line_id,confidence:reading.confidence,details:{...reading}})
    }
    const active=eventStep(candidates,entries,alerts,config,ts,source,'browser')
    states.push(active)
    return {...frame,tracks,pairs,speed:readings,active_events:active.filter(s=>s.state==='ACTIVE'||s.state==='CLEARING').length,
      calibration,run_id:`${source}/${config.revision}`,mode:synthetic?'SYNTHETIC SCENARIO TEST':'RECORDED INFERENCE REPLAY',
      model_id:synthetic?null:source,source_id:source,events:[],revision:config.revision,inference_ms:null,
      processing_fps:null,video_fps:null,dropped_frames:0,backend:'',queue_depth:0,drop_policy:''}
  })
  const last=input.at(-1)?.timestamp
  if (last!=null) for (const entry of entries.values()) {
    if (entry.alert && entry.alert.end==null) entry.alert.end=last
  }
  return {frames,alerts,states}
}

export const defaultRule:Rule={enabled:true,sensitivity:.65,confidence:.30,enter:.35,release:.45,cooldown:2,
  risk_threshold:'WARNING',snapshot:true,retention_days:14}
export const defaultConfig:Config={revision:0,source_scope:'logistics',detector_threshold:.35,forklift_anchor:[.5,1],
  collision:{horizon:4,safe_distance:1.5,relative_envelope:.09,warning_time:3,critical_time:1,tracking_threshold:.45},
  zones:[],lines:[],calibration:[],rules:Object.fromEntries(eventTypes.map(type=>[type,{...defaultRule}])) as Config['rules']}

export function frameAt<T extends {timestamp:number}>(frames:T[], time:number) {
  let low=0,high=frames.length
  while(low<high) {
    const mid=(low+high)>>>1
    if(frames[mid].timestamp<=time)low=mid+1
    else high=mid
  }
  return Math.max(0,low-1)
}
