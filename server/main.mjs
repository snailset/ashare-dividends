import { createApp } from './server.mjs'

process.umask(0o077)
// 隔离测试总是使用独立文件，生产库不会被标记成测试库。
const e2e = process.env.ASHARE_TEST_SERVER === '1'
const server = createApp({
  root: '/srv/site/current',
  filename: e2e ? '/data00/tmp/codex/test.db' : '/database/dividends.db',
  secure: process.env.ASHARE_HTTPS === '1',
  e2e,
})
server.listen(8888, '0.0.0.0', () => console.log('红利罗盘已启动，端口 8888'))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close())
