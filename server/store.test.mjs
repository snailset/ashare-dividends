import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createStore, StoreError } from './store.mjs'

function fixture(t, file = ':memory:') {
  const db = new DatabaseSync(file)
  t.after(() => { if (db.isOpen) db.close() })
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY);
    INSERT OR IGNORE INTO users VALUES (1), (2);
  `)
  return { db, ...createStore(db) }
}

const empty = { revision: 0, lots: [], watches: {}, plans: [] }
const lot = { code: '000001', name: '平安银行', price: 9.12, shares: 100 }
const plan = {
  name: '长期持有',
  filter: {
    group: 'multiple', min: '4', high: '9', industry: '', owner: '国企', maxPe: '10', maxPb: '1',
    years: '5', minTimes: '2', positive: true, excludeExpiry: false,
  },
}
const sample = { revision: 0, lots: [lot], watches: { '000001': '平安银行' }, plans: [plan] }
const status = code => e => e instanceof StoreError && e.status === code

test('重开 SQLite 文件后保留三类数据和迁移摘要，账号互不影响', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ashare-store-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test.db')
  const first = fixture(t, file)
  assert.deepEqual(first.read(1), empty)
  assert.deepEqual(first.migrate(1, sample), { ...sample, revision: 1, imported: true })
  first.db.close()
  const reopened = fixture(t, file)
  assert.deepEqual(reopened.read(1), { ...sample, revision: 1 })
  assert.equal(reopened.migrate(1, sample).imported, false)
  assert.deepEqual(reopened.read(2), empty)
  assert.equal(reopened.migrate(2, sample).imported, true)
  reopened.save(2, { ...empty, revision: 1 })
  assert.deepEqual(reopened.read(1), { ...sample, revision: 1 })
  assert.throws(() => reopened.save(null, sample), status(401))
})

test('旧版本的保存和迁移均报冲突，更新不会覆盖其他设备', t => {
  const store = fixture(t)
  const first = store.read(1)
  const second = store.read(1)
  const saved = store.save(1, { ...first, lots: [lot] })
  assert.equal(saved.revision, 1)
  assert.throws(() => store.save(1, second), status(409))
  assert.throws(() => store.migrate(1, sample), status(409))
  assert.deepEqual(store.read(1), saved)
  const latest = store.migrate(1, { ...sample, revision: saved.revision })
  assert.deepEqual(latest, { ...sample, revision: 2, imported: true })
})

test('迁移保留相同买入的笔数、自选新名称和两份同名不同条件的策略', t => {
  const store = fixture(t)
  const local = {
    ...sample,
    lots: [lot, lot, { ...lot, shares: 200 }],
    watches: { ...sample.watches, '600941': '中国移动' },
  }
  const other = { ...plan, filter: { ...plan.filter, min: '2' } }
  store.save(1, { ...sample, plans: [other], watches: { '000001': '已更新名称' } })
  const result = store.migrate(1, { ...local, revision: 1 })
  assert.deepEqual(result.lots, local.lots)
  assert.deepEqual(result.watches, { '000001': '已更新名称', '600941': '中国移动' })
  assert.deepEqual(result.plans, [other, { ...plan, name: '长期持有（迁移）' }])
  const extra = store.migrate(1, { ...local, revision: 2, lots: [lot], watches: {} })
  assert.deepEqual(extra.lots, result.lots)
  assert.deepEqual(extra.plans, result.plans)
  assert.deepEqual(extra.watches, result.watches)
})

test('迁移重试不恢复其后手动删除的记录，字段顺序和版本不影响去重', t => {
  const store = fixture(t)
  const source = { ...sample, watches: { '000001': '平安银行', '000333': '美的集团' } }
  store.migrate(1, source)
  const cleared = store.save(1, { ...empty, revision: 1 })
  const retry = store.migrate(1, {
    ...source,
    lots: [{ shares: 100, price: 9.12, name: '平安银行', code: '000001' }],
    watches: { '000333': '美的集团', '000001': '平安银行' },
  })
  assert.deepEqual(retry, { ...cleared, imported: false })
  assert.deepEqual(store.read(1), cleared)
})

test('旧策略缺失字段使用默认值，迁移重名后仍可在 24 字符限制内保存', t => {
  const store = fixture(t)
  const name = '银'.repeat(19) + '🌳估值表'
  store.save(1, { ...empty, plans: [{ ...plan, name }] })
  const input = { ...empty, revision: 1, plans: [{ name, filter: { min: '4' } }] }
  const { plans } = store.migrate(1, input)
  assert.equal(plans.length, 2)
  assert.ok(plans[1].name.length <= 24 && plans[1].name.isWellFormed())
  assert.equal(plans[1].filter.excludeExpiry, false)
  assert.equal(plans[1].filter.min, '4')
  store.save(1, { ...empty, revision: 2, plans })
})

test('无效字段拒绝整份请求，不产生部分记录', t => {
  const store = fixture(t)
  for (const input of [
    { revision: null }, { revision: -1 }, { lots: null }, { watches: [] }, { plans: undefined },
    { lots: [lot, { ...lot, price: Infinity }] }, { lots: [{ ...lot, shares: 0.5 }] },
    { watches: { bad: '名称' } }, { watches: { '000001': 12 } },
    { plans: [plan, plan] }, { plans: [{ ...plan, name: '' }] },
    ...[{ years: '6' }, { high: '2', min: '3' }, { min: 'NaN' }, { minTimes: '0.1' },
      { positive: 'true' }, { unknown: 1 }].map(filter => ({ plans: [{ ...plan, filter }] })),
  ]) {
    assert.throws(() => store.migrate(1, { ...sample, ...input }), status(400))
    assert.throws(() => store.save(1, { ...sample, ...input }), status(400))
  }
  assert.deepEqual(store.read(1), empty)
})

test('写入迁移摘要失败时回滚数据和版本，恢复后可重试', t => {
  const store = fixture(t)
  store.db.exec(`CREATE TRIGGER simulate_error BEFORE INSERT ON user_imports
    BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END;`)
  assert.throws(() => store.migrate(1, sample), /simulated write failure/)
  assert.deepEqual(store.read(1), empty)
  store.db.exec('DROP TRIGGER simulate_error')
  assert.equal(store.migrate(1, sample).imported, true)
})

test('冲突改名不占用浏览器中其他策略的原名', t => {
  const store = fixture(t)
  store.save(1, sample)
  const variant = { ...plan, filter: { ...plan.filter, min: '2' } }
  const named = { ...variant, name: '长期持有（迁移）' }
  const imported = store.migrate(1, { ...empty, revision: 1, plans: [variant, named] })
  assert.deepEqual(imported.plans, [plan, { ...variant, name: '长期持有（迁移2）' }, named])
})

test('合并后超出容量时拒绝迁移并保留已有版本', t => {
  const store = fixture(t)
  const makeLots = price => Array(27000).fill({ ...lot, price, name: '股'.repeat(36) })
  store.save(1, { ...empty, lots: makeLots(10) })
  const input = { ...empty, revision: 1, lots: makeLots(20) }
  assert.throws(() => store.migrate(1, input), status(413))
  const previous = store.read(1)
  assert.equal(previous.revision, 1)
  assert.equal(previous.lots.length, 27000)
  assert.equal(previous.lots[0].price, 10)
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM user_imports').get().n, 0)
})
