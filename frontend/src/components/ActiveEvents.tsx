import { useTranslation } from 'react-i18next'
import { Activity, ArrowRight } from 'lucide-react'
import type { EventRecord } from '../types'
import { Empty, Panel, Risk } from './Primitives'

export function ActiveEvents({events, onHistory}: {events: EventRecord[]; onHistory?: () => void}) {
  const {t} = useTranslation()
  return <Panel title={<><Activity size={16} />{t('signals')}</>} action={onHistory &&
    <button className="icon-button" onClick={onHistory} title={t('history')}><ArrowRight size={17} /></button>}>
    {!events.length && <Empty>{t('noEvents')}</Empty>}
    {events.slice(0, 6).map(event => <div key={event.id} className="signal">
      <div><strong>{t(event.type)}</strong><small>{new Date(event.recorded_at).toLocaleTimeString()} · {event.track_ids.map(id => `#${id}`).join(' / ')} · {t(`event_${event.state}`, {defaultValue: event.state})}</small></div>
      <Risk severity={event.severity} />
    </div>)}
  </Panel>
}
