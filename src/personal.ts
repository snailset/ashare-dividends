import { useEffect, useRef, useState } from 'react'
import { empty, Plan } from './model'
import { Lot, validLot } from './projection'

type Personal = { lots: Lot[]; watches: Record<string, string>; plans: Plan[] }
type Session = Personal & { user: string | null; revision: number }
type Failure = { message: string; draft: Personal }
export const offline = location.protocol === 'file:'
const keys = {
  lots: 'dividend-portfolio-v1',
  watches: 'dividend-watch-v1',
  plans: 'dividend-plans-v1',
}
const guest: Session = { user: null, revision: 0, lots: [], watches: {}, plans: [] }

function parsePersonal(data: Personal): Personal {
  const { lots, watches, plans } = data
  if (
    !Array.isArray(lots) || !lots.every(validLot) ||
    !watches || typeof watches !== 'object' || Array.isArray(watches) ||
    !Object.entries(watches).every(([code, name]) => /^[0369]\d{5}$/.test(code) && typeof name === 'string' && name) ||
    !Array.isArray(plans) || !plans.every((p) =>
      p && typeof p.name === 'string' && p.name.trim() && p.filter &&
      typeof p.filter === 'object' && !Array.isArray(p.filter) &&
      Object.keys(p.filter).length === Object.keys(empty).length &&
      Object.entries(p.filter).every(([key, value]) =>
        Object.prototype.hasOwnProperty.call(empty, key) && typeof value === typeof empty[key as keyof typeof empty],
      ),
    )
  ) throw Error('个人数据格式不正确')
  return { lots, watches, plans }
}

function initialSession(): { session: Session; error: string } {
  if (!offline) return { session: guest, error: '' }
  try {
    const data = parsePersonal({
      lots: JSON.parse(localStorage.getItem(keys.lots) ?? '[]'),
      watches: JSON.parse(localStorage.getItem(keys.watches) ?? '{}'),
      plans: JSON.parse(localStorage.getItem(keys.plans) ?? '[]'),
    })
    return { session: { ...guest, ...data }, error: '' }
  } catch {
    return { session: guest, error: '无法读取离线数据，请检查浏览器存储权限和本地记录。' }
  }
}

export function downloadDraft({ lots, watches, plans }: Personal) {
  const a = document.createElement('a')
  a.download = '红利罗盘_未保存修改_' + new Date().toISOString().slice(0, 10) + '.json'
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ lots, watches, plans }, null, 2)], {
    type: 'application/json',
  }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

async function api(route: string, body?: object): Promise<Session> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch('/api/' + route, {
      method: !body ? 'GET' : route === 'state' ? 'PUT' : 'POST',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: controller.signal,
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) {
      if (response.status === 409 && route === 'state')
        throw Error('账户或服务器记录已变化。此次修改未覆盖已有数据，请重新载入后核对。')
      throw Error(result?.error || '请求失败，请稍后重试。')
    }
    if (result?.user === null && (route === 'session' || route === 'logout')) return guest
    if (typeof result?.user !== 'string' || !Number.isSafeInteger(result.revision))
      throw Error('服务器返回异常，请重新加载。')
    return { ...parsePersonal(result), user: result.user, revision: result.revision }
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted)
      throw Error('无法确认服务器状态，请检查网络后重试。')
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

export function usePersonal() {
  const [initial] = useState(initialSession)
  const [session, setSession] = useState(initial.session)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(!offline)
  const working = useRef(!offline)
  const [failure, setFailure] = useState<Failure>()
  const [error, setError] = useState(initial.error)
  const { user } = session

  async function run(task: () => Promise<void>, draft?: Personal) {
    if (working.current) {
      if (draft) setFailure({ message: '上一笔修改仍在保存，请稍后再试。', draft })
      return false
    }
    working.current = true
    setBusy(true)
    setError('')
    try {
      await task()
      return true
    } catch (e) {
      const message = e instanceof Error ? e.message : '请求失败，请重试。'
      if (draft) setFailure({ message, draft })
      else setError(message)
      return false
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    if (offline) return
    working.current = false
    void run(async () => setSession(await api('session')))
  }, [])

  useEffect(() => {
    if (!failure && (!busy || !user)) return
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [busy, failure, user])

  function ready() {
    if (working.current) return false
    if (offline || user) return true
    setOpen(true)
    return false
  }

  function authenticate(action: 'login' | 'register' | 'logout', body: object) {
    return run(async () => {
      const next = await api(action, body)
      setSession(next)
      setOpen(false)
    })
  }

  async function save<K extends keyof Personal>(field: K, value: Personal[K]) {
    if (!offline && !user) { ready(); return false }
    const next = { ...session, [field]: value }
    const { revision, lots, watches, plans } = next
    return run(async () => {
      if (offline) {
        if (initial.error) throw Error(initial.error)
        try { localStorage.setItem(keys[field], JSON.stringify(value)) }
        catch { throw Error('浏览器无法保存数据，请检查站点存储权限和可用空间。') }
        setSession(next)
      } else {
        setSession(await api('state', { user, revision, lots, watches, plans }))
      }
    }, { lots, watches, plans })
  }

  return {
    session, busy, open, setOpen, ready, save, authenticate,
    failure, setFailure, error, setError,
  }
}

export type Account = ReturnType<typeof usePersonal>
