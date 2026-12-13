import { open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'

const assets = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/app.css', 'text/css; charset=utf-8'],
  ['/app.js', 'application/javascript; charset=utf-8'],
  ['/snapshot.js', 'application/javascript; charset=utf-8'],
  ['/logo.svg', 'image/svg+xml'],
])

// 只按固定白名单打开静态文件，数据库和备份没有 HTTP 路径。
export async function serveAsset(req, res, root, path) {
  if (path === '/') path = '/index.html'
  if (!assets.has(path) || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(404).end()
    return
  }
  const file = await open(root + path, 'r')
  try {
    const stat = await file.stat()
    const tag = `W/"${stat.ino}-${stat.size}-${stat.mtimeMs}"`
    res.setHeader('Content-Type', assets.get(path))
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('ETag', tag)
    res.setHeader('Vary', 'Accept-Encoding')
    if (req.headers['if-none-match'] === tag) return res.writeHead(304).end()
    const gzip = stat.size > 1024 && /(?:^|,\s*)gzip(?:,|$)/.test(req.headers['accept-encoding'] || '')
    if (gzip) res.setHeader('Content-Encoding', 'gzip')
    else res.setHeader('Content-Length', stat.size)
    if (req.method === 'HEAD') return res.end()
    const input = file.createReadStream({ autoClose: false })
    if (gzip) await pipeline(input, createGzip({ level: 4 }), res)
    else await pipeline(input, res)
  } finally {
    await file.close()
  }
}
