export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {credentials: 'same-origin', ...options})
  const isJson = response.headers.get('Content-Type')?.includes('application/json')
  if (!response.ok) {
    const result = isJson ? await response.json() : undefined
    const issue = result?.error?.issues?.[0]?.message
    throw new Error(issue || result?.error?.message || `HTTP ${response.status}`)
  }
  if (response.status === 204) return undefined as T
  if (!isJson) throw new Error('Unexpected response type')
  return response.json()
}

export function json(method: string, value?: unknown): RequestInit {
  return {method, headers: {'Content-Type': 'application/json'}, body: value === undefined ? undefined : JSON.stringify(value)}
}

export function downloadJson(name: string, contents: unknown) {
  const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(contents, null, 2)], {type: 'application/json'}))
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
}
