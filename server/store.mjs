import { createHash } from 'node:crypto'
import { StoreError, validate } from './validation.mjs'

export { StoreError }

// 相同代码、买价、股数可以是真实的多次买入，不能按集合去重。公司更名不影响匹配。
function mergeLots(current, incoming) {
  const key = lot => JSON.stringify([lot.code, lot.price, lot.shares])
  const counts = new Map()
  for (const row of current) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1)
  const merged = current.slice()
  for (const row of incoming) {
    const id = key(row)
    const count = counts.get(id) ?? 0
    if (count) counts.set(id, count - 1)
    else merged.push(row)
  }
  return merged
}

function mergePlans(current, incoming) {
  const plans = current.slice()
  const names = new Map(plans.map(p => [p.name, JSON.stringify(p.filter)]))
  // 生成的新名称不能占用稍后还需原名导入的另一项策略。
  const originals = new Set(incoming.map(p => p.name))
  for (const plan of incoming) {
    const conditions = JSON.stringify(plan.filter)
    let name = plan.name
    let n = 1
    while ((names.has(name) && names.get(name) !== conditions) ||
           (name !== plan.name && originals.has(name))) {
      const suffix = n === 1 ? '（迁移）' : '（迁移' + n + '）'
      let prefix = plan.name.slice(0, 24 - suffix.length)
      if (!prefix.isWellFormed()) prefix = prefix.slice(0, -1)
      name = prefix + suffix
      n++
    }
    if (!names.has(name)) {
      plans.push({ name, filter: plan.filter })
      names.set(name, conditions)
    }
  }
  return plans
}

function fingerprint({ lots, watches, plans }) {
  // 规范化属性顺序，忽略修订号。只记摘要，不另存浏览器的原始记录。
  const sortedWatches = Object.entries(watches).sort(([a], [b]) => a.localeCompare(b))
  const payload = JSON.stringify([lots, sortedWatches, plans])
  return createHash('sha256').update(payload).digest('hex')
}

export function createStore(db) {
  // 客户端按完整快照读写，三个有序数据集共用同一版本。
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_state (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      lots TEXT NOT NULL,
      watches TEXT NOT NULL,
      plans TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS user_imports (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      digest TEXT NOT NULL,
      PRIMARY KEY(user_id, digest)
    ) STRICT;
  `)
  const get = db.prepare('SELECT revision, lots, watches, plans FROM user_state WHERE user_id = ?')
  const imported = db.prepare('SELECT 1 FROM user_imports WHERE user_id = ? AND digest = ?')
  const mark = db.prepare('INSERT INTO user_imports(user_id, digest) VALUES (?, ?)')
  const put = db.prepare(`
    INSERT INTO user_state(user_id, revision, lots, watches, plans) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET revision = excluded.revision,
      lots = excluded.lots, watches = excluded.watches, plans = excluded.plans
  `)

  function read(userId) {
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new StoreError(401, '请先登录。')
    const row = get.get(userId)
    if (!row) return { revision: 0, lots: [], watches: {}, plans: [] }
    return {
      revision: row.revision,
      lots: JSON.parse(row.lots),
      watches: JSON.parse(row.watches),
      plans: JSON.parse(row.plans),
    }
  }

  function write(userId, input, migrating) {
    const incoming = validate(input)
    const digest = migrating ? fingerprint(incoming) : null
    db.exec('BEGIN IMMEDIATE')
    try {
      const current = read(userId)
      // 重试可能发生在上次提交成功、响应丢失之后。不能因此恢复后来已删除的数据。
      if (migrating && imported.get(userId, digest)) {
        db.exec('COMMIT')
        return { ...current, imported: false }
      }
      if (input.revision !== current.revision) {
        throw new StoreError(409, '其他页面已修改数据，请刷新后重试。')
      }
      const { lots, watches, plans } = migrating ? {
        lots: mergeLots(current.lots, incoming.lots),
        watches: { ...incoming.watches, ...current.watches },
        plans: mergePlans(current.plans, incoming.plans),
      } : incoming
      const columns = [lots, watches, plans].map(v => JSON.stringify(v))
      // 留出请求中用户名、版本等字段空间，保证合并后仍可整份提交。
      if (columns.reduce((n, json) => n + Buffer.byteLength(json), 0) > 8 * 1024 * 1024 - 1024) {
        throw new StoreError(413, '个人数据合计超过可保存的大小，请减少记录后重试。')
      }
      const revision = current.revision + 1
      put.run(userId, revision, ...columns)
      if (migrating) mark.run(userId, digest)
      db.exec('COMMIT')
      const next = { revision, lots, watches, plans }
      return migrating ? { ...next, imported: true } : next
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }

  return {
    read,
    save: (userId, input) => write(userId, input, false),
    migrate: (userId, input) => write(userId, input, true),
  }
}
