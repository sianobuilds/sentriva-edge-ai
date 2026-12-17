import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { TriangleAlert } from 'lucide-react'
import type { Mode, Severity } from '../types'

export const modeKey: Record<Mode, string> = {
  'LIVE INFERENCE': 'liveMode',
  'RECORDED INFERENCE REPLAY': 'replayMode',
  'SYNTHETIC SCENARIO TEST': 'syntheticMode'
}
export const count = (value: number | null | undefined, digits = 0) =>
  value == null ? '—' : value.toLocaleString(undefined, {maximumFractionDigits: digits, minimumFractionDigits: digits})
export const seconds = (value: number | null | undefined) => value == null ? '—' :
  `${Math.floor(value / 60).toString().padStart(2, '0')}:${Math.floor(value % 60).toString().padStart(2, '0')}`
export const megabytes = (value: number | null | undefined) => value == null ? '—' : `${count(value / 1_000_000, 2)} MB`

export function Risk({severity}: {severity: Severity}) {
  const {t} = useTranslation()
  return <span className={`risk risk-${severity.toLowerCase()}`}><i />{t(severity)}</span>
}

export function Panel({title, action, className = '', children}: {title?: ReactNode; action?: ReactNode; className?: string; children: ReactNode}) {
  return <section className={`panel ${className}`}>{(title || action) &&
    <div className="panel-head"><h2>{title}</h2>{action}</div>}{children}</section>
}

export function Empty({children}: {children: ReactNode}) {
  return <div className="empty">{children}</div>
}

export function Notice({message, error}: {message?: string; error?: boolean}) {
  return message ? <div className={`notice ${error ? 'notice-error' : ''}`} role={error ? 'alert' : 'status'}>
    {error && <TriangleAlert size={16} />}{message}
  </div> : null
}

export function Field({label, children}: {label: ReactNode; children: ReactNode}) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function Metric({label, value, unit}: {label: string; value: ReactNode; unit?: string}) {
  return <div className="metric"><span>{label}</span><strong>{value}{unit && <small>{unit}</small>}</strong></div>
}
