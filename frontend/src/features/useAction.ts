import { useState } from 'react'

export function useAction() {
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<unknown>, success = '') => {
    setMessage(''); setFailed(false); setBusy(true)
    try { await action(); setMessage(success) }
    catch (error) { setFailed(true); setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  return {run, message, failed, busy}
}
