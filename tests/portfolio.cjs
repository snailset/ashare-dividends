const { launchBrowser, openDashboard, readOnly, saveAndWait, waitForSync } = require('./browser.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')

async function run() {
  const b = await launchBrowser()
  const errors = []
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 850 } })
    p.on('pageerror', (e) => errors.push(String(e)))
    p.setDefaultTimeout(6000)
    const get = (s) => p.locator(s)
    const button = (name) => p.getByRole('button', { name, exact: true })
    const num = async (el) => Number((await el.innerText()).replace(/[^\d.-]/g, ''))
    const fill = async (code, price, n) => {
      const fields = get('.lot-form input')
      if (code) await fields.nth(0).fill(code)
      await fields.nth(1).fill(String(price))
      await fields.nth(2).fill(String(n))
      await saveAndWait(p, () => button('保存持仓').click())
    }
    await openDashboard(p)
    await get('.search input').fill('000001')
    await get('.company').first().click()
    await get('dialog input[type=date]').fill('1992-08-03')
    assert.match(await get('.day-value').innerText(), /42.9 元/)
    assert.equal(await get('dialog .ranges .active').innerText(), '全部')
    await get('dialog input[type=date]').fill('2013-05-28')
    assert.match(await get('.history-flag').innerText(), /仅新浪/)
    await get('dialog .plot').focus()
    await p.keyboard.press('ArrowLeft')
    assert.equal(await get('.day-value strong').innerText(), '2013-05-27')
    await get('dialog .mini button').last().click()
    await get('dialog input[type=date]').fill('1991-04-07')
    assert.equal(await get('.day-value strong').innerText(), '1991-04-06')
    const [csv] = await Promise.all([p.waitForEvent('download'), button('导出全历史').click()])
    const daily = fs
      .readFileSync(await csv.path(), 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(1)
    assert.equal(
      daily.length,
      await p.evaluate(() => window.DIVIDENDS.stocks.find((s) => s.code === '000001').days),
    )
    assert.ok(daily[0].startsWith('1991-04-03,'))
    for (const line of daily) {
      const [d, close, cash, yieldRate] = line.split(',')
      assert.ok(Math.abs((100 * Number(cash)) / Number(close) - Number(yieldRate)) < 1e-8, d)
    }
    await get('dialog .detail .flex .accent').first().click()
    assert.ok((await get('.all-years>div').count()) >= 36)
    await p.keyboard.press('Escape')
    if (readOnly) {
      assert.deepEqual(errors, [])
      console.log('历史定位和逐日导出只读检查通过，跳过持仓写入。')
      return
    }
    await get('.search input').fill('600941')
    await get('.company').first().click()
    await button('添加持仓').click()
    assert.equal(await get('.lot-form input').first().inputValue(), '600941')
    await fill(null, 100, 100)
    await button('添加持仓').click()
    await get('.lot-form input').nth(0).fill('600941')
    await get('.lot-form input').nth(1).fill('80')
    await get('.lot-form input').nth(2).fill('1.3')
    assert.ok(await button('保存持仓').isDisabled())
    await fill('中国移动', 80, 300)
    const s = await p.evaluate(() => {
      const { price, ttm } = window.DIVIDENDS.stocks.find((s) => s.code === '600941')
      return { price, ttm }
    })
    assert.equal(await num(get('.wealth strong').nth(0)), Number((400 * s.price).toFixed(2)))
    assert.equal(await num(get('.wealth strong').nth(1)), Number((400 * s.price - 34000).toFixed(2)))
    assert.equal(await num(get('.wealth strong').nth(2)), Number((400 * s.ttm).toFixed(2)))
    assert.equal(await num(get('.holdings tbody td').nth(2)), 85)
    assert.equal(await get('.monthly button').count(), 12)
    assert.ok((await get('.payment').count()) > 0)
    assert.match(await get('.payment-sub').first().innerText(), /估算|已公告/)
    if (await get('.payment details summary').count()) {
      await get('.payment details summary').first().click()
      assert.ok((await get('.payment details .pay-source').count()) >= 2)
    }
    await button('添加持仓').click()
    await fill('601939', 8, 1000)
    const dec = await p.evaluate(() => window.DIVIDENDS.asOf === '2026-12-11')
    if (dec) {
      await get('.monthly button').first().click()
      assert.match(await get('.payout-detail').innerText(), /2026-12-14/)
      assert.equal(await num(get('.payout-detail .flex b').first()), 201)
      assert.match(await get('.confirmed').innerText(), /已公告/)
    }
    const [dl] = await Promise.all([p.waitForEvent('download'), button('备份持仓').click()])
    const backup = fs.readFileSync(await dl.path())
    assert.equal(JSON.parse(backup).lots.length, 3)
    await p.reload()
    await waitForSync(p)
    await button('攒股吃息').click()
    assert.equal(await get('.holdings tbody').count(), 2)
    await get('.manage').first().click()
    await button('编辑').first().click()
    await fill(null, 80, 700)
    assert.equal(await num(get('.holdings tbody td').nth(1)), 1000)
    p.once('dialog', (d) => d.accept())
    await saveAndWait(p, () => button('删除').first().click())
    assert.equal(await num(get('.holdings tbody td').nth(1)), 300)
    p.once('dialog', (d) => d.accept())
    await saveAndWait(p, () =>
      get('input[type=file]').setInputFiles({
        name: 'restore.json',
        mimeType: 'application/json',
        buffer: backup,
      }),
    )
    await button('管理 2 笔').waitFor()
    assert.equal(await num(get('.holdings tbody td').nth(1)), 400)
    for (const width of [1440, 1080, 936, 790, 720, 480, 390, 360, 320]) {
      await p.setViewportSize({ width, height: 860 })
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        0,
        '持仓页面溢出 ' + width,
      )
    }
    await get('.holdings .company').first().click()
    assert.ok(await get('dialog h2').first().isVisible())
    assert.deepEqual(errors, [])
    console.log('通过逐日导出、历史定位、持仓合并与编辑、公告与月度估算、刷新、备份恢复和 9 种屏宽检查。')
  } finally {
    await b.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
