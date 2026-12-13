// 该用例只在明确标记为隔离环境的临时服务上运行，所有账户均为当次随机创建。
const assert = require('node:assert/strict')
const { launchBrowser, openDashboard, credentials, isolated, waitForSync } = require('./browser.cjs')

const lot = { code: '600941', name: '中国移动', price: 86.5, shares: 100 }
const legacy = {
  'dividend-portfolio-v1': [lot, lot],
  'dividend-watch-v1': { '000001': '平安银行' },
  'dividend-plans-v1': [{
    name: '浏览器旧策略',
    filter: {
      group: '', min: '3.5', high: '', industry: '', owner: '国企', maxPe: '', maxPb: '',
      years: '3', minTimes: '', positive: true, excludeExpiry: false,
    },
  }],
}
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function seed(page) {
  await page.evaluate((entries) => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, JSON.stringify(value))
  }, legacy)
  await page.reload()
}

async function account(page, user, register = false) {
  await button(page, '登录').click()
  if (register) await button(page, '切换到注册').click()
  await page.locator('input[name=username]').fill(user.username)
  await page.locator('input[name=password]').fill(user.password)
  await page.locator('form button[type=submit]').click()
  await waitForSync(page)
}

async function read(page) {
  const result = await page.request.get(new URL('/api/state', page.url()).href)
  assert.equal(result.status(), 200)
  return result.json()
}

async function migrate(page, first) {
  const prompt = page.locator('section[aria-label="浏览器数据迁移"]')
  await button(prompt, '查看并迁移').click()
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/migrate') && r.request().method() === 'POST'),
    button(page, '确认迁移').click(),
  ])
  assert.equal(response.status(), 200)
  assert.equal((await response.json()).imported, first)
  await page.getByRole('status').filter({ hasText: first ? '迁移完成' : '这份数据已迁移过' }).waitFor()
  await page.keyboard.press('Escape')
  await waitForSync(page)
  await prompt.waitFor({ state: 'hidden' })
  const original = await page.evaluate((keys) => Object.fromEntries(
    keys.map((key) => [key, JSON.parse(localStorage.getItem(key))]),
  ), Object.keys(legacy))
  assert.deepEqual(original, legacy, '原浏览器数据必须保留')
}

async function run() {
  if (!isolated) return
  const browser = await launchBrowser()
  const errors = []
  async function newDevice() {
    const page = await browser.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror', (err) => errors.push(err.message))
    await openDashboard(page, { register: false })
    return page
  }
  try {
    const user = credentials()
    const first = await newDevice()
    await seed(first)
    await account(first, user, true)
    const empty = await read(first)
    assert.deepEqual([empty.lots, empty.watches, empty.plans], [[], {}, []], '确认前不上传')
    await migrate(first, true)
    const saved = await read(first)
    assert.deepEqual([saved.lots, saved.watches, saved.plans], Object.values(legacy))
    await first.reload()
    await waitForSync(first)
    assert.equal(await first.locator('section[aria-label="浏览器数据迁移"]').count(), 0)

    // 另一个浏览器上下文没有旧键或登录 Cookie，三类数据必须来自服务端。
    const second = await newDevice()
    await account(second, user)
    assert.deepEqual(await read(second), saved)
    await button(second, '攒股吃息').click()
    assert.equal(await second.locator('.holdings tbody td').nth(1).innerText(), '200')
    await button(second, '管理 2 笔').waitFor()
    await second.locator('nav button').filter({ hasText: '我的自选' }).click()
    assert.match(await second.locator('.company').first().innerText(), /平安银行/)
    await button(second, '策略库').click()
    await second.locator('.plan h3').filter({ hasText: '浏览器旧策略' }).waitFor()
    await second.keyboard.press('Escape')

    await seed(second)
    await migrate(second, false)
    assert.deepEqual(await read(second), saved, '重复确认不应二次计入')

    await button(first, '我的账户').click()
    await button(first, '退出登录').click()
    await button(first, '登录').waitFor()
    assert.equal((await first.request.get(new URL('/api/state', first.url()).href)).status(), 401)
    await account(first, credentials(), true)
    const other = await read(first)
    assert.deepEqual([other.lots, other.watches, other.plans], [[], {}, []], '切换账户不应泄露记录')

    // 在没有旧浏览器键的设备上导出，再通过另一个账号验证 JSON 迁移只在确认后发生。
    await button(second, '我的账户').click()
    const [download] = await Promise.all([
      second.waitForEvent('download'),
      button(second, '导出个人数据').click(),
    ])
    const contents = await require('node:fs/promises').readFile(await download.path())
    const exported = JSON.parse(contents.toString('utf8'))
    assert.deepEqual(Object.keys(exported).sort(), ['lots', 'plans', 'version', 'watches'])
    assert.deepEqual([exported.lots, exported.watches, exported.plans], Object.values(legacy))
    await second.keyboard.press('Escape')
    await button(first, '我的账户').click()
    await first.locator('.account-actions input[type=file]').setInputFiles({
      name: 'browser-data.json', mimeType: 'application/json', buffer: contents,
    })
    await first.getByText('迁移 JSON 文件', { exact: true }).waitFor()
    assert.deepEqual(await read(first), other, '导入预览不能直接修改服务器数据')
    await button(first, '确认迁移').click()
    await first.getByRole('status').filter({ hasText: '迁移完成' }).waitFor()
    const imported = await read(first)
    assert.deepEqual([imported.lots, imported.watches, imported.plans], Object.values(legacy))
    assert.deepEqual(await read(second), saved, '另一个账号导入不影响原账号')
    await first.keyboard.press('Escape')
    console.log('三类数据 JSON 导出、导入预览和确认迁移通过。')

    // 只在该测试页模拟写入失败，确认界面有明确错误且服务端旧记录未受影响。
    await second.route('**/api/state', (route) => route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, json: { error: '测试写入失败' } }) : route.fallback())
    await second.locator('.favorite').first().click()
    await second.getByRole('alert').first().waitFor()
    assert.deepEqual(await read(second), saved)
    assert.deepEqual(errors, [])
    console.log('已验证迁移确认、原记录保留、同批多笔、重复迁移、跨浏览器读取、退出、账户隔离和写入失败。')
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
