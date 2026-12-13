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

test('重开 SQLite 文件后保留三类数据，账号互不影响', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ashare-store-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test.db')
  const first = fixture(t, file)
  assert.deepEqual(first.read(1), empty)
  assert.deepEqual(first.save(1, sample), { ...sample, revision: 1 })
  first.db.close()
  const reopened = fixture(t, file)
  assert.deepEqual(reopened.read(1), { ...sample, revision: 1 })
  assert.deepEqual(reopened.read(2), empty)
  reopened.save(2, sample)
  reopened.save(2, { ...empty, revision: 1 })
  assert.deepEqual(reopened.read(2), { ...empty, revision: 2 })
  assert.deepEqual(reopened.read(1), { ...sample, revision: 1 })
  assert.throws(() => reopened.save(null, sample), status(401))
})

test('首次保存和后续更新均拒绝过期版本，保留多笔相同持仓', t => {
  const store = fixture(t)
  assert.throws(() => store.save(1, { ...sample, revision: 1 }), status(409))
  const first = store.save(1, sample)
  assert.throws(() => store.save(1, empty), status(409))
  const second = store.save(1, { ...first, lots: [lot, lot] })
  assert.deepEqual(second, { ...sample, revision: 2, lots: [lot, lot] })
  assert.throws(() => store.save(1, first), status(409))
  assert.deepEqual(store.read(1), second)
})

test('无效字段拒绝整份请求，不产生部分记录', t => {
  const store = fixture(t)
  for (const input of [
    { revision: null }, { revision: -1 }, { lots: null }, { watches: [] }, { plans: undefined },
    { lots: [lot, { ...lot, price: Infinity }] }, { lots: [{ ...lot, shares: 0.5 }] },
    { watches: { bad: '名称' } }, { watches: { '000001': 12 } },
    { plans: [plan, plan] }, { plans: [{ ...plan, name: '' }] }, { plans: [{ ...plan, filter: {} }] },
    ...[{ years: '6' }, { high: '2', min: '3' }, { min: 'NaN' }, { minTimes: '0.1' },
      { positive: 'true' }, { unknown: 1 }].map(fields => ({
      plans: [{ ...plan, filter: { ...plan.filter, ...fields } }],
    })),
  ]) {
    assert.throws(() => store.save(1, { ...sample, ...input }), status(400))
  }
  assert.deepEqual(store.read(1), empty)
})
