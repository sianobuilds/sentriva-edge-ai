import { createContext, useContext, useRef, type ComponentProps, type RefObject } from 'react'
import { Maximize, Pause, Play, Repeat, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { VideoStage, type Overlay } from '../components/VideoStage'
import { count, seconds } from '../components/Primitives'

export interface Playback {
  video:RefObject<HTMLVideoElement>; synthetic:boolean; playing:boolean; ready:boolean
  time:number; duration:number; looping:boolean; overlays:Overlay
  onPlayback:(playing:boolean)=>void; onReady:(element:HTMLVideoElement)=>void
  seek:(time:number)=>void; toggle:()=>void; repeat:()=>void; reset:()=>void
}
export const PlaybackContext=createContext<Playback|null>(null)

export function ReplayStage(props:ComponentProps<typeof VideoStage>) {
  const {t}=useTranslation()
  const playback=useContext(PlaybackContext)!
  const full=useRef<HTMLDivElement>(null)
  return <div ref={full} className="replay-player">
    <VideoStage {...props} overlays={playback.overlays} syntheticPreview={playback.synthetic}
      browserReplay={{video:playback.video,onPlayback:playback.onPlayback,onReady:playback.onReady}}
      imageUrl={playback.synthetic?undefined:'/replay/poster.jpg'}/>
    <div className="transport">
      <button className="icon-button" disabled={!playback.ready} aria-label={t(playback.playing?'pause':'play')} onClick={playback.toggle}>
        {playback.playing?<Pause size={17}/>:<Play size={17}/>}</button>
      <button className="icon-button" disabled={!playback.ready} aria-label={t('reset')} onClick={playback.reset}><RotateCcw size={16}/></button>
      <span className="time-code">{seconds(playback.time)}</span>
      <input className="seek" type="range" step=".05" min="0" max={playback.duration || 1} disabled={!playback.ready}
        value={Math.min(playback.time,playback.duration)} aria-label={t('seek')} onChange={event=>playback.seek(Number(event.target.value))}/>
      <span className="time-code">{count(playback.duration,1)} s</span>
      <button className="icon-button" aria-label={t('loop')} aria-pressed={playback.looping} onClick={playback.repeat}><Repeat size={16}/></button>
      <button className="icon-button" aria-label={t('fullscreen')} onClick={()=>void full.current?.requestFullscreen().catch(()=>{})}><Maximize size={16}/></button>
    </div>
  </div>
}
