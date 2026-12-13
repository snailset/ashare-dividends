// 每次使用独立的浏览器上下文，不读取用户的浏览器资料。
const { chromium } = require('playwright')
const { existsSync } = require('node:fs')
const { pathToFileURL } = require('node:url')

function launchBrowser() {
  if (process.platform === 'win32' && !process.env.CHROME_BIN) {
    return chromium.launch({ channel: 'msedge', headless: true })
  }
  const chrome = '/usr/bin/google-chrome'
  const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
  return chromium.launch({ executablePath, headless: true })
}

async function openDashboard(page) {
  const target = process.argv[2] || process.env.ASHARE_TEST_URL || 'dist/index.html'
  const url = /^(https?|file):\/\//i.test(target) ? new URL(target) : pathToFileURL(target)
  if (url.protocol === 'file:') await page.context().setOffline(true)
  // 大快照下载和刷新需要更长时间，操作控件仍沿用用例自己的超时。
  page.setDefaultNavigationTimeout(60000)
  const response = await page.goto(url.href)
  if (response && !response.ok()) throw new Error('HTTP ' + response.status() + ' ' + url.href)
}

module.exports = { launchBrowser, openDashboard }
