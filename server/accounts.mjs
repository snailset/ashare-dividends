import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { StoreError } from './store.mjs'

const derive = promisify(scrypt)
const lifetime = 30 * 24 * 3600
const digest = token => createHash('sha256').update(token).digest('hex')
const cookie = (token, age, secure) =>
  `ashare_session=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`

function passwordHash(password, salt) {
  return derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
}

export function createAccounts(db, secure = false) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL,
      salt BLOB NOT NULL, password_hash BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
  `)
  const find = db.prepare('SELECT * FROM users WHERE username = ?')
  const add = db.prepare(`INSERT INTO users(username,salt,password_hash)
                          VALUES (?,?,?) ON CONFLICT(username) DO NOTHING`)
  const identify = db.prepare(`SELECT u.id, u.username FROM sessions s JOIN users u ON u.id=s.user_id
                               WHERE s.digest=? AND s.expires>unixepoch()`)
  const issue = db.prepare('INSERT INTO sessions VALUES (?,?,unixepoch()+?)')
  const revoke = db.prepare('DELETE FROM sessions WHERE digest=? OR expires<=unixepoch()')
  const attempts = new Map()

  function sessionId(req) {
    const token = /(?:^|;\s*)ashare_session=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || '')
    return token ? digest(token[1]) : ''
  }

  async function authenticate(req, res, body, register) {
    const username = typeof body.username === 'string' ? body.username.trim() : ''
    const { password } = body
    if (!/^[\p{Script=Han}a-zA-Z0-9_.-]{2,32}$/u.test(username))
      throw new StoreError(400, '账号需为 2–32 个汉字、字母、数字、下划线、点或短横线。')
    if (typeof password !== 'string' || password.length < 8 || password.length > 128 || !password.trim())
      throw new StoreError(400, '密码需为 8–128 个字符，不能全为空格。')

    const address = req.socket.remoteAddress
    const now = Date.now()
    for (const [key, item] of attempts) if (item.until <= now) attempts.delete(key)
    const attempt = attempts.get(address) || { count: 0, until: now + 60000 }
    attempts.set(address, attempt)
    if (++attempt.count > 20) throw new StoreError(429, '请求较多，请一分钟后重试。')

    const account = find.get(username)
    const salt = account?.salt || randomBytes(16)
    const hash = await passwordHash(password, salt)
    let id
    if (register) {
      const result = add.run(username, salt, hash)
      if (!result.changes) throw new StoreError(409, '账号已存在，请登录或更换账号。')
      id = result.lastInsertRowid
    } else {
      if (!account || !timingSafeEqual(hash, account.password_hash))
        throw new StoreError(401, '账号或密码不正确。')
      id = account.id
    }
    const token = randomBytes(32).toString('base64url')
    revoke.run(sessionId(req))
    issue.run(digest(token), id, lifetime)
    res.setHeader('Set-Cookie', cookie(token, lifetime, secure))
    return { id, username }
  }

  return {
    authenticate,
    current: req => identify.get(sessionId(req)),
    logout(req, res) {
      revoke.run(sessionId(req))
      res.setHeader('Set-Cookie', cookie('', 0, secure))
    },
  }
}
