import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync } from 'node:fs'

process.umask(0o077)
mkdirSync('/database/backups', { recursive: true })
const filename = '/database/backups/dividends-' + new Date().toISOString().replaceAll(':', '-') + '.db'
const source = new DatabaseSync('/database/dividends.db', { readOnly: true })
try {
  await backup(source, filename)
} finally {
  source.close()
}
// 还原备份时要求用户重新登录。
const copy = new DatabaseSync(filename)
try {
  copy.exec('PRAGMA journal_mode=DELETE; DELETE FROM sessions;')
  if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
    throw new Error('备份完整性检查失败。')
} finally {
  copy.close()
}
console.log(filename)
