import { lazy, Suspense, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import {
  Activity, AudioLines, BarChart3, Camera, Cpu, Crosshair, Gauge, Globe2, History,
  Radio, Radar, ShieldCheck, SlidersHorizontal
} from 'lucide-react'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/noto-sans-jp/400.css'
import '@fontsource/noto-sans-jp/600.css'
import '@fontsource/noto-sans-kr/400.css'
import '@fontsource/noto-sans-kr/600.css'
import './locales'
import './style.css'
import { useRuntime } from './hooks/runtime'
import { Monitor } from './pages/Monitor'
import { Speed, Zones } from './pages/Editors'
import { Rules } from './pages/Rules'
import { EventHistory } from './pages/EventHistory'
import { Device } from './pages/Device'
import { Demo } from './pages/Demo'
import { modeKey } from './components/Primitives'

const Collision = lazy(() => import('./pages/Collision').then(module => ({default: module.Collision})))
const Models = lazy(() => import('./pages/Models').then(module => ({default: module.Models})))

const pages = [
  {id:'monitor', subtitle:'subMonitor', icon:Camera}, {id:'collision', subtitle:'subCollision', icon:Radar},
  {id:'zones', subtitle:'subZones', icon:Crosshair}, {id:'speed', subtitle:'subSpeed', icon:Gauge},
  {id:'rules', subtitle:'subRules', icon:SlidersHorizontal}, {id:'history', subtitle:'subHistory', icon:History},
  {id:'models', subtitle:'subModels', icon:BarChart3}, {id:'device', subtitle:'subDevice', icon:Cpu},
  {id:'demo', subtitle:'subDemo', icon:AudioLines}
] as const
type Page = typeof pages[number]['id']
function initialPage(): Page {
  const id = location.hash.slice(1)
  return pages.find(page => page.id === id)?.id || 'monitor'
}

function App() {
  const {t,i18n} = useTranslation()
  const [page,setPage] = useState<Page>(initialPage)
  const r = useRuntime()
  const navigate = (key: Page) => {setPage(key); history.replaceState(null,'',`#${key}`)}
  const description = pages.find(item => item.id === page)!
  const currentModel = r.modelIndex?.items.find(model => model.id === (r.status.model_id || r.modelIndex?.active))
  const currentMode = r.status.mode || 'LIVE INFERENCE'
  return <>
    <header className="header">
      <div className="header-inner">
        <a href="#monitor" className="brand" onClick={event => {event.preventDefault(); navigate('monitor')}} aria-label="SENTRIVA Edge AI">
          <span className="brand-icon"><ShieldCheck size={23} strokeWidth={1.9}/></span>
          <span><b>SENTRIVA <em>Edge AI</em></b><small>INDUSTRIAL SAFETY INTELLIGENCE</small></span>
        </a>
        <div className="header-data">
          <span className={`connection ${r.online ? 'online' : ''}`}><i className="dot"/>{t(r.online ? 'connected' : 'offline')}</span>
          <span className="header-model" title={r.status.model_version || currentModel?.version}><Cpu size={15}/>{currentModel ? `${currentModel.id.toUpperCase()} · E${currentModel.epoch}` : 'CPU'}</span>
          <span className={`mode-tag ${currentMode === 'SYNTHETIC SCENARIO TEST' ? 'mode-synthetic' : ''}`}><Radio size={14}/>{t(modeKey[currentMode])}</span>
          <label className="language"><Globe2 size={15}/><select aria-label="Language" value={i18n.language}
            onChange={event => void i18n.changeLanguage(event.target.value)}>
            <option value="ja">日本語</option><option value="en">English</option><option value="ko">한국어</option>
          </select></label>
        </div>
      </div>
      <nav className="navigation" aria-label="SENTRIVA">
        {pages.map(({id,icon: Icon}) => <button key={id} type="button" aria-current={page === id ? 'page' : undefined}
          onClick={() => navigate(id)} className={page === id ? 'nav-tab active' : 'nav-tab'}><Icon size={15}/><span>{t(id)}</span></button>)}
      </nav>
    </header>
    <main className="app-main">
      <div className="page-heading"><div><h1>{t(page)}</h1><p>{t(description.subtitle)}</p></div>
        <span className="state-indicator"><Activity size={15}/><b>{t(r.status.state === 'idle' ? 'ready' : r.status.state)}</b></span></div>
      {page === 'monitor' && <Monitor r={r} openHistory={() => navigate('history')}/>}
      {page === 'collision' && <Suspense fallback={<p>{t('ready')}</p>}><Collision r={r}/></Suspense>}
      {page === 'zones' && <Zones r={r}/>}
      {page === 'speed' && <Speed r={r}/>}
      {page === 'rules' && <Rules r={r}/>}
      {page === 'history' && <EventHistory r={r}/>}
      {page === 'models' && <Suspense fallback={<p>{t('ready')}</p>}><Models r={r}/></Suspense>}
      {page === 'device' && <Device r={r}/>}
      {page === 'demo' && <Demo r={r}/>}
    </main>
    <footer><span><ShieldCheck size={14}/>{t('certification')}</span><span className="mono">SENTRIVA · {r.system?.version || '0.1.0'}</span></footer>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
