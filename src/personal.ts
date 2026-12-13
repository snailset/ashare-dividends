import { useEffect, useMemo, useRef, useState } from 'react'
import { empty, Plan } from './model'
import { Lot, validLot } from './projection'

export type Personal = { lots: Lot[]; watches: Record<string, string>; plans: Plan[] }
type Session = Personal & { user: string | null; revision: number }
type Failure = { message: string; draft: Personal }
export const offline = location.protocol === 'file:'
const keys = {
  lots: 'dividend-portfolio-v1',
  watches: 'dividend-watch-v1',
  plans: 'dividend-plans-v1',
}
const guest: Session = { user: null, revision: 0, lots: [], watches: {}, plans: [] }

export function hasRecords(data: Personal) {
  return data.lots.length > 0 || Object.keys(data.watches).length > 0 || data.plans.length > 0
}

export function parsePersonal(data: Personal): Personal {
  const { lots, watches, plans } = data
  if (
    !Array.isArray(lots) || !lots.every(validLot) ||
    !watches || typeof watches !== 'object' || Array.isArray(watches) ||
    !Object.entries(watches).every(([code, name]) => /^[0369]\d{5}$/.test(code) && typeof name === 'string' && name) ||
    !Array.isArray(plans) || !plans.every((p) =>
      p && typeof p.name === 'string' && p.name.trim() && p.filter &&
      typeof p.filter === 'object' && !Array.isArray(p.filter) &&
      Object.entries(p.filter).every(([key, value]) =>
        Object.prototype.hasOwnProperty.call(empty, key) && typeof value === typeof empty[key as keyof typeof empty],
      ),
    )
  ) throw Error('个人数据格式不正确')
  // 早期版本的筛选条件可能缺少后来新增的字段。
  return { lots, watches, plans: plans.map((p) => ({ name: p.name, filter: { ...empty, ...p.filter } })) }
}

function readBrowser() {
  try {
    const data = parsePersonal({
      lots: JSON.parse(localStorage.getItem(keys.lots) ?? '[]'),
      watches: JSON.parse(localStorage.getItem(keys.watches) ?? '{}'),
      plans: JSON.parse(localStorage.getItem(keys.plans) ?? '[]'),
    })
    return { data, error: '' }
  } catch {
    return { data: guest, error: '无法完整读取此浏览器的旧数据。请检查站点存储和原记录，原内容已保留。' }
  }
}

// 只用作本机提示的标记。实际去重由服务端独立完成。
function marker(user: string, data: Personal) {
  let hash = 2166136261
  for (const char of JSON.stringify([user, data.lots, data.watches, data.plans]))
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return 'dividend-migrated-v1-' + (hash >>> 0).toString(16)
}

function isMarked(key: string) {
  try { return localStorage.getItem(key) === '1' } catch { return false }
}

export function downloadPersonal({ lots, watches, plans }: Personal) {
  const a = document.createElement('a')
  a.download = '红利罗盘_个人数据_' + new Date().toISOString().slice(0, 10) + '.json'
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, lots, watches, plans })], {
    type: 'application/json',
  }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

async function api(route: string, body?: object) {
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
      if (response.status === 409 && (route === 'state' || route === 'migrate'))
        throw Error('账户或服务器记录已变化。此次修改未覆盖已有数据，请重新载入后核对。')
      throw Error(result?.error || '请求失败，请稍后重试。')
    }
    if (result?.user === null && (route === 'session' || route === 'logout')) return guest
    if (typeof result?.user !== 'string' || !Number.isSafeInteger(result.revision))
      throw Error('服务器返回异常，请重新加载。')
    return { ...parsePersonal(result), user: result.user, revision: result.revision, imported: result.imported }
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted)
      throw Error('无法确认服务器状态，请检查网络后重试。')
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

export function usePersonal() {
  const [browser] = useState(readBrowser)
  const [session, setSession] = useState<Session>(() => offline ? { ...guest, ...browser.data } : guest)
  const [open, setOpen] = useState(false)
  const [later, setLater] = useState(false)
  const [busy, setBusy] = useState(!offline)
  const working = useRef(!offline)
  const [failure, setFailure] = useState<Failure>()
  const [error, setError] = useState(browser.error && offline ? browser.error : '')
  const [notice, setNotice] = useState('')
  const [completed, setCompleted] = useState('')
  const { user } = session
  const key = useMemo(
    () => user && hasRecords(browser.data) ? marker(user, browser.data) : '',
    [user, browser.data],
  )
  const migrated = !!key && (key === completed || isMarked(key))

  async function run(task: () => Promise<void>, draft?: Personal) {
    if (working.current) {
      if (draft) setFailure({ message: '上一笔修改仍在保存，请稍后再试。', draft })
      return false
    }
    working.current = true
    setBusy(true)
    setError('')
    setNotice('')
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
      setLater(false)
      setOpen(false)
    })
  }

  async function save<K extends keyof Personal>(field: K, value: Personal[K]) {
    if (!offline && !user) { ready(); return false }
    const next = { ...session, [field]: value }
    const { revision, lots, watches, plans } = next
    return run(async () => {
      if (offline) {
        if (browser.error) throw Error(browser.error)
        try { localStorage.setItem(keys[field], JSON.stringify(value)) }
        catch { throw Error('浏览器无法保存数据，请检查站点存储权限和可用空间。') }
        setSession(next)
      } else {
        setSession(await api('state', { user, revision, lots, watches, plans }))
      }
    }, { lots, watches, plans })
  }

  function migrate(source: Personal) {
    return run(async () => {
      const result = await api('migrate', { user, revision: session.revision, ...source })
      setSession(result)
      if (source === browser.data) {
        setCompleted(key)
        try { localStorage.setItem(key, '1') } catch { /* 标记不可写时仍由服务器去重。 */ }
      }
      setNotice('imported' in result && result.imported ? '迁移完成，原始数据已保留。' : '这份数据已迁移过，没有重复添加。')
    })
  }

  return {
    session, busy, open, setOpen, browser, ready, save, migrate, authenticate,
    failure, setFailure, error, setError, notice, migrated,
    prompt: !!user && !later && !migrated && (!!key || !!browser.error),
    dismiss: () => setLater(true),
  }
}

export type Account = ReturnType<typeof usePersonal>
