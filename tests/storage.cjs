// 该用例只在明确标记为隔离环境的临时服务上运行，所有账户均为当次随机创建。
const assert = require('node:assert/strict')
const { launchBrowser, openDashboard, credentials, isolated, waitForSync, saveAndWait } = require('./browser.cjs')

const button = (page, name) => page.getByRole('button', { name, exact: true })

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

async function savePersonalData(page) {
  await page.locator('.search input').fill('000001')
  await saveAndWait(page, () => button(page, '加入自选平安银行').click())
  await button(page, '清除搜索').click()
  await button(page, '策略筛选').click()
  await page.locator('.numeric input').first().fill('3.5')
  await page.locator('.save input[type=checkbox]').check()
  await page.locator('.save input[type=text]').fill('跨设备策略')
  await saveAndWait(page, () => page.locator('form button.primary').click())

  await button(page, '攒股吃息').click()
  await button(page, '添加持仓').click()
  await page.getByLabel('股票名称或代码').fill('600941')
  await page.getByLabel('买入价（元/股）').fill('86.5')
  await page.getByLabel('持股数量（股）').fill('200')
  await saveAndWait(page, () => button(page, '保存持仓').click())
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
    await account(first, user, true)
    await savePersonalData(first)
    const saved = await read(first)
    assert.deepEqual(saved.watches, { '000001': '平安银行' })
    assert.deepEqual(saved.lots, [{ code: '600941', name: '中国移动', price: 86.5, shares: 200 }])
    assert.equal(saved.plans[0].filter.min, '3.5')

    // 独立浏览器上下文使用同一账户登录，三类数据都应能从服务端读回。
    const second = await newDevice()
    await account(second, user)
    assert.deepEqual(await read(second), saved)
    await button(second, '攒股吃息').click()
    assert.equal(await second.locator('.holdings tbody td').nth(1).innerText(), '200')
    await second.locator('nav button').filter({ hasText: '我的自选' }).click()
    assert.match(await second.locator('.company').first().innerText(), /平安银行/)
    await button(second, '策略库').click()
    await second.locator('.plan h3').filter({ hasText: '跨设备策略' }).waitFor()
    await second.keyboard.press('Escape')

    // 第二个页面仍持有旧版本，不能用它覆盖第一个页面刚保存的记录。
    await button(first, '股息看板').click()
    await first.locator('.search input').fill('600941')
    await saveAndWait(first, () => button(first, '加入自选中国移动').click())
    const latest = await read(first)
    const [conflict] = await Promise.all([
      second.waitForResponse((r) => r.url().endsWith('/api/state') && r.request().method() === 'PUT'),
      button(second, '移除自选平安银行').click(),
    ])
    assert.equal(conflict.status(), 409)
    assert.match(await second.getByRole('alert').innerText(), /未覆盖已有数据/)
    await button(second, '重新载入').waitFor()
    assert.deepEqual(await read(second), latest)

    await button(first, '我的账户').click()
    await button(first, '退出登录').click()
    await button(first, '登录').waitFor()
    assert.equal((await first.request.get(new URL('/api/state', first.url()).href)).status(), 401)
    await account(first, credentials(), true)
    const other = await read(first)
    assert.deepEqual([other.lots, other.watches, other.plans], [[], {}, []], '切换账户不应泄露记录')

    await first.route('**/api/state', (route) => route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, json: { error: '测试写入失败' } }) : route.fallback())
    await first.locator('.favorite').first().click()
    assert.match(await first.getByRole('alert').innerText(), /测试写入失败/)
    const [draft] = await Promise.all([
      first.waitForEvent('download'),
      button(first, '下载修改副本').click(),
    ])
    const copy = JSON.parse(await require('node:fs/promises').readFile(await draft.path(), 'utf8'))
    assert.equal(Object.keys(copy.watches).length, 1)
    await button(first, '返回').click()
    assert.deepEqual(await read(first), other)
    assert.deepEqual(errors, [])
    console.log('已验证持仓、自选和策略保存、跨浏览器读取、并发冲突、退出、账户隔离和写入失败。')
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
