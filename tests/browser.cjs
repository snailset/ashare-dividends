// 每次使用独立的浏览器上下文，不读取用户的浏览器资料。
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { existsSync } = require('node:fs')
const { pathToFileURL } = require('node:url')

const target = process.argv[2] || process.env.ASHARE_TEST_URL || 'dist/index.html'
const url = /^(https?|file):\/\//i.test(target) ? new URL(target) : pathToFileURL(target)
const offline = url.protocol === 'file:'
const isolated = !offline && process.env.ASHARE_E2E === '1'
const readOnly = !offline && !isolated

function launchBrowser() {
  if (process.platform === 'win32' && !process.env.CHROME_BIN) {
    return chromium.launch({ channel: 'msedge', headless: true })
  }
  const chrome = '/usr/bin/google-chrome'
  const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
  return chromium.launch({ executablePath, headless: true })
}

function credentials() {
  return { username: 'test' + randomBytes(6).toString('hex'), password: randomBytes(16).toString('hex') }
}

// 线上回归只读。允许写入需要测试端和服务端同时明确标记为隔离测试环境。
async function openDashboard(page, { register = true } = {}) {
  if (offline) {
    await page.context().setOffline(true)
  } else {
    if (isolated) {
      const health = await page.request.get(url.origin + '/api/health', { maxRedirects: 0 })
      assert.ok(health.ok() && (await health.json()).e2e === true, '拒绝向非隔离数据库写入测试数据')
    }
    await page.route('**/*', (route) => {
      const request = route.request()
      if (['GET', 'HEAD'].includes(request.method())) return route.continue()
      if (isolated && new URL(request.url()).origin === url.origin) return route.continue()
      return route.abort()
    })
    if (isolated && register) {
      const response = await page.request.post(url.origin + '/api/register', {
        data: credentials(),
        headers: { Origin: url.origin },
        maxRedirects: 0,
      })
      assert.equal(response.status(), 200, '临时测试账户注册失败')
    }
  }
  // 大快照下载和刷新需要更长时间，操作控件仍沿用用例自己的超时。
  page.setDefaultNavigationTimeout(60000)
  const response = await page.goto(url.href)
  if (response && !response.ok()) throw new Error('HTTP ' + response.status() + ' ' + url.href)
  if (isolated && register) await waitForSync(page)
}

async function waitForSync(page) {
  if (isolated) await page.locator('button[aria-label="我的账户"][data-sync="saved"]').waitFor()
}

// 先监听写响应再操作，避免点击后立即刷新导致尚未完成的请求被浏览器取消。
async function saveAndWait(page, action) {
  assert.ok(!readOnly, '线上检查不允许写入')
  if (offline) return action()
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url() === url.origin + '/api/state' && r.request().method() === 'PUT'),
    action(),
  ])
  assert.equal(response.status(), 200, '个人数据保存失败')
  await waitForSync(page)
}

module.exports = {
  launchBrowser, openDashboard, credentials, isolated, readOnly, waitForSync, saveAndWait,
}
