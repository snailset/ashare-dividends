import { StoreError, validate } from './validation.mjs'

export { StoreError }

function requireUser(userId) {
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new StoreError(401, '请先登录。')
}

export function createStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_state (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      lots TEXT NOT NULL,
      watches TEXT NOT NULL,
      plans TEXT NOT NULL
    ) STRICT;
  `)
  const get = db.prepare('SELECT revision, lots, watches, plans FROM user_state WHERE user_id = ?')
  const insert = db.prepare(`
    INSERT INTO user_state(user_id, revision, lots, watches, plans) VALUES (?, 1, ?, ?, ?)
    ON CONFLICT(user_id) DO NOTHING
  `)
  const update = db.prepare(`
    UPDATE user_state SET revision = revision + 1, lots = ?, watches = ?, plans = ?
    WHERE user_id = ? AND revision = ?
  `)

  function read(userId) {
    requireUser(userId)
    const row = get.get(userId)
    if (!row) return { revision: 0, lots: [], watches: {}, plans: [] }
    return {
      revision: row.revision,
      lots: JSON.parse(row.lots),
      watches: JSON.parse(row.watches),
      plans: JSON.parse(row.plans),
    }
  }

  function save(userId, input) {
    requireUser(userId)
    const state = validate(input)
    const columns = [state.lots, state.watches, state.plans].map(value => JSON.stringify(value))
    // 版本检查与整份数据的写入在同一条 SQL 中完成，首次保存也不能覆盖另一台设备。
    const result = input.revision === 0
      ? insert.run(userId, ...columns)
      : update.run(...columns, userId, input.revision)
    if (result.changes !== 1) throw new StoreError(409, '其他页面已修改数据，请刷新后重试。')
    return { revision: input.revision + 1, ...state }
  }

  return { read, save }
}
