import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty, Field, Panel, Risk, count } from '../components/Primitives'
import { downloadJson } from '../stores/api'
import { eventTypes } from '../types'
import type { Alert, ReplayFrame } from './engine'
import { frameAt } from './engine'
import { asset, load, replayVideo, save, type Source, type Tracks } from './session'

export function Timeline({events, seek}: {events:Alert[]; seek:(time:number)=>void}) {
  const {t}=useTranslation()
  return <Panel title={t('publicTimeline')}><div className="panel-body timeline-list">
    {!events.length ? <Empty>{t('noEvents')}</Empty> : events.map(event=><button type="button" key={event.id}
      className="timeline-entry" onClick={()=>seek(event.confirmed)}>
      <b>{count(event.confirmed,2)} s</b><span>{t(event.type)} · {event.tracks.map(id=>'#'+id).join(' / ')}</span>
      <Risk severity={event.severity}/></button>)}
  </div></Panel>
}

async function renderCapture(source:Source,event:Alert) {
  const data=await asset<Tracks>(source.file)
  const frame=data.frames[frameAt(data.frames,event.confirmed)]
  const cv=document.createElement('canvas')
  cv.width=640;cv.height=360
  const ctx=cv.getContext('2d')!
  if(source.synthetic) {
    ctx.fillStyle='#142130';ctx.fillRect(0,0,640,360)
    ctx.strokeStyle='#314358'
    for(let i=32;i<640;i+=32){ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i,360);ctx.stroke()}
    for(let i=32;i<360;i+=32){ctx.beginPath();ctx.moveTo(0,i);ctx.lineTo(640,i);ctx.stroke()}
  } else {
    const video=document.createElement('video'), url=URL.createObjectURL(await replayVideo())
    video.muted=true;video.preload='auto'
    const mediaEvent=(name:string)=>new Promise<void>((resolve,reject)=>{
      const timer=window.setTimeout(()=>reject(new Error('Media timeout')),8000)
      video.addEventListener(name,()=>{clearTimeout(timer);resolve()},{once:true})
      video.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Media error'))},{once:true})
    })
    try {
      const loaded=mediaEvent('loadeddata');video.src=url;await loaded
      if(event.confirmed>0) {const seeked=mediaEvent('seeked');video.currentTime=event.confirmed;await seeked}
      ctx.drawImage(video,0,0,640,360)
    } finally {
      video.removeAttribute('src');video.load();URL.revokeObjectURL(url)
    }
  }
  paintTracks(ctx,frame,event.tracks)
  ctx.fillStyle='#f0f4f8';ctx.font='14px sans-serif'
  ctx.fillText(`${source.synthetic?'SYNTHETIC':'RECORDED'} · ${event.confirmed.toFixed(2)} s`,12,24)
  return cv.toDataURL('image/jpeg',.72)
}

function paintTracks(ctx:CanvasRenderingContext2D,frame:ReplayFrame,ids:number[]) {
  for(const track of frame.tracks.filter(t=>ids.includes(t.track_id))) {
    const [x,y,w,h]=track.bbox
    const color=track.class_id===0?'#40dbee':'#ffc267'
    ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=2
    ctx.strokeRect(640*x,360*y,640*w,360*h)
    ctx.font='13px sans-serif'
    ctx.fillText(`${track.class_name} #${track.track_id}`,640*x+4,Math.max(38,360*y-4))
  }
}

export function ReplayHistory({events,sources}: {events:Alert[];sources:Source[]}) {
  const {t}=useTranslation()
  const [filter,setFilter]=useState('')
  const [provenance,setProvenance]=useState('')
  const [selected,setSelected]=useState<Alert>()
  const [preview,setPreview]=useState('')
  const [failed,setFailed]=useState(false)
  const filtered=[...events].filter(e=>(!filter || e.type===filter) && (!provenance||e.provenance===provenance))
    .sort((a,b)=>a.source.localeCompare(b.source) || a.confirmed-b.confirmed || a.id.localeCompare(b.id))
  useEffect(()=>{
    let alive=true
    setPreview('');setFailed(false)
    if(!selected?.snapshot) return
    const source=sources.find(item=>item.id===selected.source)
    if(!source) return
    const previous=load<Record<string,string>>('snapshots',{})
    if(previous[selected.id]) {setPreview(previous[selected.id]);return}
    void renderCapture(source,selected).then(uri=>{
      save('snapshots',Object.fromEntries([...Object.entries(previous).slice(-15),[selected.id,uri]]))
      if(alive)setPreview(uri)
    }).catch(()=>{if(alive)setFailed(true)})
    return ()=>{alive=false}
  },[selected,sources])
  const exportCsv=()=>{
    const escape=(value:unknown)=>{
      const raw=String(value??'')
      const safe=/^[=+\-@\t\r\n]/.test(raw) ? "'"+raw : raw
      return '"'+safe.replaceAll('"','""')+'"'
    }
    const keys=['source','provenance','type','severity','start','confirmed','end','tracks','zone','confidence','revision','details'] as const
    const lines=[keys.join(','),...filtered.map(event=>keys.map(key=>escape(typeof event[key]==='object'?JSON.stringify(event[key]):event[key])).join(','))]
    const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv;charset=utf-8'}))
    const anchor=document.createElement('a');anchor.href=url;anchor.download='sentriva-replay-events.csv';anchor.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <Panel title={t('history')} action={<div className="button-row">
    <button className="button secondary small-button" onClick={exportCsv}>CSV</button>
    <button className="button secondary small-button" onClick={()=>downloadJson('sentriva-replay-events.json',filtered)}>JSON</button></div>}>
    <div className="panel-body form-two">
      <Field label={t('type')}><select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">{t('all')}</option>
        {eventTypes.map(type=><option key={type} value={type}>{t(type)}</option>)}</select></Field>
      <Field label={t('publicOrigin')}><select value={provenance} onChange={event=>setProvenance(event.target.value)}><option value="">{t('all')}</option>
        {['browser','recorded','synthetic','nativeSynthetic'].map(origin=><option key={origin} value={origin}>{t('publicOrigin_'+origin)}</option>)}</select></Field>
    </div>
    {filtered.length ? <div className="table-wrap"><table><thead><tr>{['source','publicOrigin','type','severity','from','duration','ids','zones','state'].map(key=><th key={key}>{t(key)}</th>)}</tr></thead>
      <tbody>{filtered.map(event=><tr key={event.id}><td>{event.source}</td><td>{t('publicOrigin_'+event.provenance)}</td>
        <td><button className="link-button" onClick={()=>setSelected(event)}>{t(event.type)}</button></td>
        <td><Risk severity={event.severity}/></td><td>{count(event.confirmed,2)} s</td>
        <td>{event.end!=null?count(event.end-event.start,2)+' s':'—'}</td><td>{event.tracks.map(id=>'#'+id).join(', ')}</td>
        <td>{String(event.details.zone_name || event.zone || '—')}</td><td>{t(event.end==null?'ACTIVE':'CLEARED')}</td></tr>)}</tbody></table></div>
    : <Empty>{t('noEvents')}</Empty>}
    {selected && <div className="modal-shade" onClick={()=>setSelected(undefined)}><section className="panel modal" role="dialog" aria-modal="true"
      aria-label={t('eventDetails')} onClick={event=>event.stopPropagation()}><div className="panel-head">
      <h2>{t(selected.type)}</h2><button className="button secondary" onClick={()=>setSelected(undefined)}>{t('close')}</button></div>
      <div className="panel-body form-stack"><Risk severity={selected.severity}/><p>{t('publicOrigin_'+selected.provenance)} · {count(selected.confirmed,2)} s</p>
        {preview ? <div className="snapshot-large"><img src={preview} alt={t('snapshot')}/></div> :
          <Empty>{t(failed?'publicUnavailable':selected.snapshot?'ready':'disabled')}</Empty>}
        <pre className="raw-details">{JSON.stringify(selected.details,null,2)}</pre>
      </div></section></div>}
  </Panel>
}
