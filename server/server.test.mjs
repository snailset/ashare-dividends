import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from './server.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'ashare-api-'))
  const filename = join(root, 'dividends.db')
  await writeFile(join(root, 'index.html'), 'test page')
  await writeFile(join(root, 'snapshot.js'), 'test snapshot')
  let server, origin
  async function restart() {
    if (server) await new Promise(resolve => server.close(resolve))
    server = createApp({ root, filename })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:' + server.address().port
  }
  await restart()
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true })
  })
  async function request(path, body, cookie = '', headers = {}) {
    return fetch(origin + '/api/' + path, {
      method: !body ? 'GET' : path === 'state' ? 'PUT' : 'POST',
      headers: { origin, cookie, 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    })
  }
  return { request, restart, filename, get: path => fetch(origin + path) }
}

const account = { username: '跨设备测试', password: 'test-only-example' }
const changed = {
  user: account.username, revision: 0, watches: { '600900': '长江电力' },
  lots: [{ code: '600941', name: '中国移动', price: 90, shares: 100 }],
  plans: [{
    name: '示例策略',
    filter: {
      group: '', min: '3', high: '', industry: '', owner: '', maxPe: '', maxPb: '',
      years: '', minTimes: '', positive: false, excludeExpiry: false,
    },
  }],
}

test('匿名访问不泄露数据，静态文件仅允许公开产物', async t => {
  const { get, request } = await fixture(t)
  assert.deepEqual(await (await request('health')).json(), { ok: true, e2e: false })
  assert.deepEqual(await (await request('session')).json(), { user: null })
  assert.equal((await request('state')).status, 401)
  assert.equal((await request('state', changed)).status, 401)
  const page = await get('/')
  assert.equal(await page.text(), 'test page')
  const cached = await fetch(page.url, { headers: { 'If-None-Match': page.headers.get('etag') } })
  assert.equal(cached.status, 304)
  for (const url of ['/dividends.db', '/database/dividends.db', '/database/backups/x.db', '/.git/config', '/server.mjs']) {
    assert.equal((await get(url)).status, 404)
  }
})

test('请求来源、格式、大小和登录限制', async t => {
  const { request } = await fixture(t)
  assert.equal((await request('register', account, '', { origin: 'https://elsewhere.invalid' })).status, 403)
  assert.equal((await request('register', account, '', { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await request('register', { ...account, password: 'short' })).status, 400)
  assert.equal((await request('register', { ...account, password: 'a'.repeat(8192) })).status, 413)
})

test('注册、持久化登录、跨设备冲突、切换账号与主动注销', async t => {
  const { request, restart, filename } = await fixture(t)
  const response = await request('register', account)
  const header = response.headers.get('set-cookie')
  assert.match(header, /HttpOnly; SameSite=Strict/)
  const cookie = header.split(';')[0]
  assert.equal((await response.json()).revision, 0)
  assert.equal((await request('register', account)).status, 409)
  const saved = await (await request('state', changed, cookie)).json()
  assert.deepEqual(saved, { ...changed, revision: 1 })
  await restart()
  const session = await request('session', null, cookie)
  assert.equal(session.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await session.json(), saved)
  assert.equal((await request('login', { ...account, password: 'wrong-example' })).status, 401)
  const other = await request('login', account)
  assert.deepEqual(await other.json(), saved)
  const otherCookie = other.headers.get('set-cookie').split(';')[0]
  assert.equal((await request('state', changed, otherCookie)).status, 409)
  assert.equal((await request('state', { ...saved, user: '另一个账户' }, cookie)).status, 409)
  assert.deepEqual(await (await request('state', null, cookie)).json(), saved)
  assert.equal((await request('logout', {}, cookie)).status, 200)
  assert.equal((await request('state', null, cookie)).status, 401)
  assert.equal((await request('state', null, otherCookie)).status, 200)
  const db = new DatabaseSync(filename)
  db.exec('UPDATE sessions SET expires = 0')
  db.close()
  assert.equal((await request('state', null, otherCookie)).status, 401)
})
