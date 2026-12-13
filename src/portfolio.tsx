import { useRef, useState } from 'react'
import {
  Download,
  Upload,
  Plus,
  Pencil,
  Trash2,
  Wallet,
  Coins,
  ChevronDown,
  ChevronRight,
  CalendarDays,
  ShieldCheck,
} from 'lucide-react'
import { amount, asOf, direction, pct, period, pool, Stock, stocks } from './model'
import { Panel, Source } from './panels'
import { offline } from './personal'
import { firstMonth, forecast, Lot, monthLabel, Payment, positions, validLot } from './projection'

const money = (v: number) =>
  v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const yuan = (v: number) => '¥' + money(v)
const gain = (v: number) => (v > 0 ? '+' : '') + money(v)
const sum = (rows: Payment[]) => rows.reduce((a, e) => a + e.gross, 0)
function backup(lots: Lot[]) {
  const a = document.createElement('a')
  a.download = '攒股吃息_持仓_' + asOf + '.json'
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ version: 1, lots }, null, 2)], { type: 'application/json' }),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

function HoldingForm({
  busy,
  initial,
  code,
  done,
  cancel,
}: {
  busy: boolean
  code: string
  initial?: Lot
  done: (lot: Lot) => void
  cancel: () => void
}) {
  const [query, setQuery] = useState(initial?.code ?? code)
  const [price, setPrice] = useState(initial ? String(initial.price) : '')
  const [shares, setShares] = useState(initial ? String(initial.shares) : '')
  const q = query.replace(/\s+/g, '').toUpperCase()
  const filtered = stocks.filter((s) => (s.code + s.name.toUpperCase()).includes(q))
  const s =
    pool.get(q) ??
    filtered.find((s) => s.name.toUpperCase() === q) ??
    (filtered.length === 1 ? filtered[0] : undefined)
  const lot = { code: s?.code ?? '', name: s?.name ?? '', price: Number(price), shares: Number(shares) }
  const ok = validLot(lot)
  return (
    <form
      className="lot-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (ok) done(lot)
      }}
    >
      <div className="panel-content">
        <label>
          股票名称或代码
          <input
            aria-label="股票名称或代码"
            placeholder="如 中国移动 或 600941"
            value={query}
            autoComplete="off"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {s ? (
          <div className="picked">
            <b>
              {s.name} · {s.code}
            </b>
            <span>收盘 {s.price.toFixed(2)} 元</span>
          </div>
        ) : (
          <div className="candidates">
            {filtered.slice(0, 10).map((item) => (
              <button type="button" key={item.code} onClick={() => setQuery(item.code)}>
                {item.name} <small>{item.code}</small>
              </button>
            ))}
            {!filtered.length && <p>当前股票池未收录，请先添加到长期跟踪名单并更新数据。</p>}
          </div>
        )}
        <div className="fields">
          <label>
            买入价（元/股）
            <input
              type="number"
              step="any"
              min="0"
              max="1000000"
              required
              placeholder="0.00"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          <label>
            持股数量（股）
            <input
              type="number"
              step="1"
              min="1"
              max="1000000000"
              required
              placeholder="100"
              inputMode="numeric"
              value={shares}
              onChange={(e) => setShares(e.target.value)}
            />
          </label>
        </div>
        <div className="lot-preview">
          <div>
            持仓成本 <b>{ok ? yuan(lot.price * lot.shares) : '—'}</b>
          </div>
          <div>
            最新市值 <b>{ok && s ? yuan(s.price * lot.shares) : '—'}</b>
          </div>
          <div>
            近 12 个月税前股息 <b className="accent">{ok && s ? yuan(s.ttm * lot.shares) : '—'}</b>
          </div>
        </div>
        <p>
          同一股票可分批录入，自动计算加权均价。请填写当前实际股数，送转或卖出后可修改持仓。股息按当前股数折算。
        </p>
      </div>
      <div className="panel-actions">
        <button type="button" className="btn" onClick={cancel}>
          取消
        </button>
        <button className="btn primary" disabled={!ok || busy} type="submit">
          {busy ? '保存中…' : '保存持仓'}
        </button>
      </div>
    </form>
  )
}

function IncomeCalendar({ payments, open }: { payments: Payment[]; open: (s: Stock) => void }) {
  const [chosen, choose] = useState<number | null>(null)
  const months = Array.from({ length: 12 }, (_, i) => {
    const n = firstMonth + i
    const list = payments.filter((p) => p.month === n)
    return { n, list, total: sum(list), actual: sum(list.filter((p) => p.actual)) }
  })
  const max = Math.max(...months.map((m) => m.total), 0.01)
  const selection = months.find((m) => m.n === chosen) ?? months.find((m) => m.total > 0) ?? months[0]
  return (
    <section className="card payout">
      <div className="payout-main">
        <div className="flex">
          <h3>
            <CalendarDays size={18} />
            预计分红日历
          </h3>
          <div className="payout-legend">
            <span>已公告</span>
            <span>历史估算</span>
          </div>
        </div>
        <div className="payout-total">
          {monthLabel(firstMonth)} 至 {monthLabel(firstMonth + 11)} <b>预计 {yuan(sum(payments))}</b>
        </div>
        <div className="monthly">
          {months.map((m) => (
            <button
              key={m.n}
              title={monthLabel(m.n) + ' · ' + yuan(m.total)}
              aria-label={monthLabel(m.n) + ' 预计 ' + money(m.total) + ' 元'}
              aria-pressed={m.n === selection.n}
              onClick={() => choose(m.n)}
            >
              <div className="m-bar">
                <div style={{ height: (100 * m.total) / max + '%' }}>
                  <i style={{ height: (m.total ? (100 * m.actual) / m.total : 0) + '%' }} />
                </div>
              </div>
              <span>{(m.n % 12) + 1}月</span>
            </button>
          ))}
        </div>
      </div>
      <div className="payout-detail">
        <div className="flex">
          <h3>{monthLabel(selection.n)}</h3>
          <b>{yuan(selection.total)}</b>
        </div>
        {selection.list.length ? (
          <div className="payment-lines">
            {selection.list.map((p, i) => (
              <div className="payment" key={p.key + i}>
                <div className="flex">
                  <button onClick={() => open(p.stock)}>
                    {p.stock.name}
                    <ChevronRight size={13} />
                  </button>
                  <strong>{yuan(p.gross)}</strong>
                </div>
                <div className="payment-sub">
                  <span className={p.actual ? 'confirmed' : ''}>{p.actual ? '已公告' : '估算'}</span>
                  {period(p.period)} · {amount(p.cash)} 元 × {p.shares} 股
                </div>
                {p.actual ? (
                  <div className="pay-source">
                    {p.actual.payDate ? '发放日 ' + p.actual.payDate : '除息日 ' + p.actual.exDate}
                    {p.actual.recordDate && ' · 登记日 ' + p.actual.recordDate}
                    <Source event={p.actual} />
                  </div>
                ) : (
                  <details>
                    <summary>估算依据</summary>
                    {p.basis.map((e) => (
                      <div className="pay-source" key={e.exDate + e.period}>
                        {(e.payDate || e.exDate).slice(0, 7)} · 每股 {amount(e.cash)} 元<Source event={e} />
                      </div>
                    ))}
                  </details>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="no-pay">
            {payments.length ? '该月暂无预计分红' : '暂无待除息公告或足够的历史记录'}
          </p>
        )}
      </div>
    </section>
  )
}

export function Portfolio({
  busy,
  open,
  lots,
  save,
  initialCode,
  clearCode,
}: {
  busy: boolean
  initialCode: string
  clearCode: () => void
  open: (s: Stock) => void
  lots: Lot[]
  save: (lots: Lot[]) => Promise<boolean>
}) {
  const [edit, setEdit] = useState<number | null>(initialCode ? -1 : null)
  const [expanded, setExpanded] = useState('')
  const upload = useRef<HTMLInputElement>(null)
  const current = positions(lots)
  const valid = current.filter((p) => p.stock)
  const cost = valid.reduce((a, p) => a + p.cost, 0)
  const market = valid.reduce((a, p) => a + p.stock!.price * p.shares, 0)
  const ttm = valid.reduce((a, p) => a + p.stock!.ttm * p.shares, 0)
  const payments = valid.flatMap((p) => forecast(p.stock!, p.shares))
  const pending = sum(payments.filter((p) => p.actual))
  function close() {
    setEdit(null)
    clearCode()
  }
  async function add(lot: Lot) {
    const next = edit === -1 ? [...lots, lot] : lots.map((v, i) => (i === edit ? lot : v))
    if (await save(next)) close()
  }
  function remove(i: number) {
    const item = lots[i]
    if (confirm('删除 ' + item.name + ' 的这笔 ' + item.shares + ' 股持仓？'))
      save(lots.filter((_, n) => n !== i))
  }
  async function restore(file: File) {
    try {
      if (file.size > 2000000) throw Error()
      const data = JSON.parse(await file.text())
      if (
        data.version !== 1 ||
        !Array.isArray(data.lots) ||
        !data.lots.length ||
        !data.lots.every(validLot)
      )
        throw Error()
      if (!lots.length || confirm('将用导入的 ' + data.lots.length + ' 笔持仓替换现有记录，确定继续？')) {
        const saved = await save(
          data.lots.map(({ code, price, shares, name }: Lot) => ({
            code,
            price,
            shares,
            name: pool.get(code)?.name ?? name,
          })),
        )
        if (saved) setExpanded('')
      }
    } catch {
      alert('无法导入，请选择由攒股吃息导出的有效 JSON 备份。')
    }
  }
  return (
    <>
      <div className="title wallet-title">
        <div className="heading">
          <h1>攒股吃息</h1>
          <span className="index-label">
            {current.length} 只持仓 · {lots.length} 笔
          </span>
        </div>
        <div className="actions">
          <input
            hidden
            disabled={busy}
            ref={upload}
            type="file"
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void restore(f)
            }}
          />
          <button className="btn" disabled={busy} onClick={() => upload.current?.click()}>
            <Upload />
            导入备份
          </button>
          {!!lots.length && (
            <button className="btn" onClick={() => backup(lots)}>
              <Download />
              备份持仓
            </button>
          )}
          <button className="btn primary" disabled={busy} onClick={() => setEdit(-1)}>
            <Plus />
            添加持仓
          </button>
        </div>
      </div>
      {valid.length !== current.length && (
        <p className="stale">
          有 {current.length - valid.length} 只持仓不在当前股票池，已保留记录，暂不计入汇总和日历。
        </p>
      )}
      <div className="wealth">
        <div className="card">
          <span>持仓总市值（元）</span>
          <strong>{money(market)}</strong>
          <small>买入成本 {yuan(cost)}</small>
        </div>
        <div className="card">
          <span>浮动盈亏（元）</span>
          <strong className={direction(market - cost)}>{gain(market - cost)}</strong>
          <small>收益率 {cost ? pct(((market - cost) * 100) / cost) : '—'}</small>
        </div>
        <div className="card income">
          <span>近 12 个月股息（元）</span>
          <strong>{money(ttm)}</strong>
          <small>成本股息率 {cost ? pct((ttm * 100) / cost) : '—'}</small>
        </div>
        <div className="card">
          <span>未来 12 个月预计（元）</span>
          <strong>{money(sum(payments))}</strong>
          <small>其中已公告 {yuan(pending)}</small>
        </div>
      </div>
      {lots.length ? (
        <>
          <IncomeCalendar payments={payments} open={open} />
          <details className="projection-note">
            <summary>按当前股数估算税前股息，实际发放以公告和持股资格为准。查看计算方法</summary>
            <p>
              近 12 个月股息 = 每股滚动派息 ×
              当前股数，不代表实际到账。浮动盈亏只计算价差，未计股息、费用和税款。
            </p>
            <p>
              日历从收盘数据所在月起展示 12
              个月，优先采用已公告待发放的实施方案。缺发放日时以除息月份代替。其余按近 36
              个月内至少两次同类报告期的派息记录，取最常见的间隔月数和送转调整后每股金额中位数。未来股数按当前持仓不变估计。缺少足够记录时不做推算。
            </p>
          </details>
          <section className="card list">
            <div className="tablehead">
              <h3>
                我的持仓 <em>{current.length} 只</em>
              </h3>
              <small>收盘于 {asOf} · 金额单位为元</small>
            </div>
            <div className="scroll">
              <table className="holdings">
                <thead>
                  <tr>
                    <th>股票</th>
                    <th>持股数量</th>
                    <th>买入均价</th>
                    <th>收盘价</th>
                    <th>市值</th>
                    <th>浮动盈亏</th>
                    <th>近 12 月股息</th>
                    <th>成本股息率</th>
                    <th>操作</th>
                  </tr>
                </thead>
                {current.map((p) => {
                  const s = p.stock,
                    v = s ? s.price * p.shares : 0
                  const unfolded = expanded === p.code
                  return (
                    <tbody key={p.code}>
                      <tr>
                        <td>
                          <button className="company" disabled={!s} onClick={() => s && open(s)}>
                            {p.name}
                            <small>
                              {p.code}
                              {!s ? ' · 暂停更新' : ''}
                            </small>
                          </button>
                        </td>
                        <td>{p.shares.toLocaleString()}</td>
                        <td>{Number((p.cost / p.shares).toFixed(4))}</td>
                        <td>{s ? s.price.toFixed(2) : '—'}</td>
                        <td>{s ? money(v) : '—'}</td>
                        <td className={s ? direction(v - p.cost) : ''}>{s ? gain(v - p.cost) : '—'}</td>
                        <td className="yield">{s ? money(s.ttm * p.shares) : '—'}</td>
                        <td>{s ? pct((s.ttm * p.shares * 100) / p.cost) : '—'}</td>
                        <td>
                          <button
                            className="manage"
                            aria-expanded={unfolded}
                            onClick={() => setExpanded(unfolded ? '' : p.code)}
                          >
                            管理 {p.lots.length} 笔 <ChevronDown size={14} />
                          </button>
                        </td>
                      </tr>
                      {unfolded &&
                        p.lots.map((i) => (
                          <tr key={i} className="lot-row">
                            <td colSpan={9}>
                              <div>
                                {p.name} · 买入价 {lots[i].price} 元 × {lots[i].shares.toLocaleString()} 股
                                <b>成本 {yuan(lots[i].price * lots[i].shares)}</b>
                                <button disabled={busy} onClick={() => setEdit(i)}>
                                  <Pencil size={14} />
                                  编辑
                                </button>
                                <button disabled={busy} onClick={() => remove(i)}>
                                  <Trash2 size={14} />
                                  删除
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  )
                })}
              </table>
            </div>
          </section>
        </>
      ) : (
        <div className="card wallet-empty">
          <div>
            <Wallet size={38} />
            <Coins size={21} />
          </div>
          <h2>记录第一笔持仓</h2>
          <p>填入股票、买入价和股数，查看市值、成本股息率和每月预计分红。</p>
          <button className="btn primary" disabled={busy} onClick={() => setEdit(-1)}>
            <Plus />
            添加第一笔
          </button>
        </div>
      )}
      <p className="privacy">
        <ShieldCheck size={15} />
        {offline
          ? '持仓只保存在当前浏览器。可从“离线数据”导出并迁移到网站。'
          : '持仓保存在当前账户下，可在其他设备登录查看。请妥善保管导出的备份。'}
      </p>
      {edit !== null && (
        <Panel title={edit === -1 ? '添加持仓' : '编辑持仓'} close={close}>
          <HoldingForm busy={busy} code={initialCode} initial={lots[edit]} done={add} cancel={close} />
        </Panel>
      )}
    </>
  )
}
