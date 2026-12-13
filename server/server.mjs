import { createServer } from 'node:http'
import { stat } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createAccounts } from './accounts.mjs'
import { createStore, StoreError } from './store.mjs'
import { serveAsset } from './static.mjs'

async function parseBody(req, maxBytes) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
    throw new StoreError(415, '仅支持 JSON 数据。')
  const chunks = []
  let size = 0
  if (Number(req.headers['content-length']) > maxBytes) throw new StoreError(413, '提交内容过大。')
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) throw new StoreError(413, '提交内容过大。')
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch { /* 统一为格式错误 */ }
  throw new StoreError(400, '数据格式不正确。')
}

function respond(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

export function createApp({ filename, root, e2e = false, secure = false }) {
  const db = new DatabaseSync(filename)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
  const accounts = createAccounts(db, secure)
  const store = createStore(db)

  async function api(req, res, path) {
    const action = req.method + ' ' + path
    if (action === 'GET /api/health') {
      db.prepare('SELECT 1 FROM users LIMIT 1').get()
      const files = await Promise.all(['index.html', 'snapshot.js'].map(f => stat(root + '/' + f)))
      if (!files.every(f => f.isFile() && f.size)) throw new StoreError(503, '网页未发布。')
      return { ok: true, e2e }
    }
    const auth = action === 'POST /api/login' || action === 'POST /api/register'
    const write = action === 'PUT /api/state' || action === 'POST /api/migrate'
    if (req.method !== 'GET') {
      const origin = (secure ? 'https://' : 'http://') + req.headers.host
      if (req.headers.origin !== origin) throw new StoreError(403, '请从本站页面提交。')
    }
    if (auth) {
      const body = await parseBody(req, 4096)
      const user = await accounts.authenticate(req, res, body, path === '/api/register')
      return { user: user.username, ...store.read(user.id) }
    }
    if (action === 'POST /api/logout') {
      await parseBody(req, 4096)
      accounts.logout(req, res)
      return { user: null }
    }
    if (!write && action !== 'GET /api/session' && action !== 'GET /api/state')
      throw new StoreError(404, '接口不存在。')

    const body = write ? await parseBody(req, 8 * 1024 * 1024) : null
    const user = accounts.current(req)
    if (!user && action === 'GET /api/session') return { user: null }
    if (!user) throw new StoreError(401, '请重新登录后再操作。')
    if (!write) return { user: user.username, ...store.read(user.id) }

    // 多个标签共享同一会话。另一个标签切换账号后，旧页面不能覆盖新账号。
    const { user: expected, ...data } = body
    if (expected !== user.username) throw new StoreError(409, '登录账号已切换，请刷新页面。')
    const save = path === '/api/migrate' ? store.migrate : store.save
    return { user: user.username, ...save(user.id, data) }
  }

  const server = createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    const path = req.url.split('?')[0]
    try {
      if (path.startsWith('/api/')) respond(res, 200, await api(req, res, path))
      else await serveAsset(req, res, root, path)
    } catch (error) {
      if (res.destroyed || res.headersSent) return res.destroy()
      if (error instanceof StoreError) return respond(res, error.status, { error: error.message })
      if (error.code === 'ENOENT') return respond(res, 404, { error: '资源不存在。' })
      console.error('Request failed:', error.code || error.name)
      respond(res, 500, { error: '服务器操作失败，请稍后重试。' })
    }
  })
  server.once('close', () => db.close())
  return server
}
