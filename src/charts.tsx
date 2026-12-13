import { useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, CircleHelp, Download } from 'lucide-react'
import { asOf, dates, direction, amount, cashAt, exportHistory, pct, Stock, tiers } from './model'

function median(values: number[]) {
  values.sort((a, b) => a - b)
  const i = Math.floor(values.length / 2)
  return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2
}

function rangeStart(months: number) {
  const dt = new Date(asOf)
  const last = dt.getUTCDate()
  dt.setUTCDate(1)
  dt.setUTCMonth(dt.getUTCMonth() - months + 1)
  dt.setUTCDate(0)
  dt.setUTCDate(Math.min(last, dt.getUTCDate()))
  return dt.toISOString().slice(0, 10)
}

export function Trend({
  rows,
  detail = false,
  explain,
}: {
  rows: Stock[]
  detail?: boolean
  explain?: () => void
}) {
  const [months, setMonths] = useState(detail ? 12 : 6)
  const [hover, setHover] = useState<number | null>(null)
  const [pinDate, setPinDate] = useState('')
  const [userDate, setUserDate] = useState('')
  const [price, setPrice] = useState(false)
  const series = useMemo(() => {
    const after = months ? rangeStart(months) : ''
    return dates.flatMap((d, i) => {
      if (d < after) return []
      const vals = rows
        .map((s) => (price ? s.prices[i] : s.yieldHistory[i]))
        .filter((v): v is number => v !== null)
      return vals.length ? [{ date: d, index: i, y: median(vals), n: vals.length }] : []
    })
  }, [rows, months, price])
  const end = series[series.length - 1]
  const vals = series.map((p) => p.y)
  const pinned = useMemo(() => {
    if (!pinDate) return null
    const next = series.findIndex((p) => p.date > pinDate)
    return next < 0 ? series.length - 1 : Math.max(0, next - 1)
  }, [series, pinDate])
  function seek(day: string) {
    setUserDate(day)
    if (day && (day < rows[0].firstDay || day > end.date)) return
    if (day && day < series[0].date) setMonths(0)
    setPinDate(day)
    setHover(null)
  }
  const unit = price ? '元' : '%'
  const change = end.y - series[0].y
  const low = Math.min(...vals),
    high = Math.max(...vals)
  const span = Math.max(0.04, high - low)
  const magnitude = Math.pow(10, Math.floor(Math.log10(span / 4)))
  const step = Math.max(0.01, (Math.ceil((span / 3.5 / magnitude) * 4) / 4) * magnitude)
  const floor = Math.max(0, (high + low) / 2 - step * 2)
  const y = (v: number) => 150 - ((v - floor) / (step * 4)) * 150
  const x = (i: number) => (i / Math.max(1, series.length - 1)) * 640
  const path = useMemo(
    () => series.map(({ y: v }, i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ',' + y(v).toFixed(2)).join(' '),
    [series, floor, step],
  )
  const h = Math.min(hover ?? pinned ?? series.length - 1, series.length - 1)
  const point = series[h]
  const color = direction(change)
  const Arrow = change >= 0 ? ArrowUpRight : ArrowDownRight
  const gradient = detail ? 'detail-fill' : 'main-fill'
  return (
    <div className={'trend ' + (detail ? 'detail-trend' : 'card')}>
      <div className="trend-top">
        {detail ? (
          <div className="segments mini">
            <button className={!price ? 'active' : ''} onClick={() => setPrice(false)}>
              股息率
            </button>
            <button className={price ? 'active' : ''} onClick={() => setPrice(true)}>
              收盘价
            </button>
          </div>
        ) : (
          <h3>
            股息率中位数{' '}
            <button className="icon" onClick={explain} aria-label="查看股息率口径">
              <CircleHelp size={15} />
            </button>
          </h3>
        )}
        <div className="segments ranges">
          {[1, 3, 6, 12, 36, 60, 120, 0].map((m) => (
            <button
              key={m}
              className={m === months ? 'active' : ''}
              onClick={() => {
                seek('')
                setMonths(m)
                setHover(null)
              }}
            >
              {!m ? '全部' : m >= 12 ? m / 12 + '年' : m + '月'}
            </button>
          ))}
        </div>
      </div>
      {!detail && (
        <div className="metric">
          <strong>
            {end.y.toFixed(2)}
            <span>%</span>
          </strong>
          <span className={'delta ' + color}>
            <Arrow size={16} strokeWidth={2.2} />
            {Math.abs(change).toFixed(2)} 个百分点
          </span>
          <small>较期初</small>
        </div>
      )}
      <div
        className="plot"
        onPointerLeave={() => setHover(null)}
        onClick={() => {
          if (detail && hover !== null) seek(series[hover].date)
        }}
        tabIndex={detail ? 0 : undefined}
        aria-label={detail ? '左右方向键查看逐日数据' : '股息率中位数'}
        onKeyDown={(e) => {
          if (!detail || !['ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return
          e.preventDefault()
          setHover(null)
          if (e.key === 'Escape') e.stopPropagation()
          seek(
            e.key === 'Escape'
              ? ''
              : series[Math.min(series.length - 1, Math.max(0, h + (e.key === 'ArrowLeft' ? -1 : 1)))].date,
          )
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setHover(
            Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * (series.length - 1)),
          )
        }}
      >
        {[0, 1, 2, 3, 4].map((t) => (
          <div className="gridline" key={t} style={{ top: t * 25 + '%' }}>
            <span>
              {(floor + step * (4 - t)).toFixed(2)}
              {price ? '' : '%'}
            </span>
          </div>
        ))}
        <svg className="area" width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 640 150">
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#13b6a2" stopOpacity=".23" />
              <stop offset="100%" stopColor="#13b6a2" stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path d={path + ' L640 150 L0 150 Z'} fill={'url(#' + gradient + ')'} />
          <path
            d={path}
            fill="none"
            stroke="#009982"
            strokeWidth="2.25"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span className={'x-label x' + i} key={i} style={{ left: i * 20 + '%' }}>
            {series[Math.round((i / 5) * (series.length - 1))].date
              .slice(...(months > 12 || !months ? [0, 7] : [5, 10]))
              .replace('-', '/')}
          </span>
        ))}
        {(hover !== null || pinned !== null) && (
          <div className="guide" style={{ left: x(h) / 6.4 + '%' }}>
            <div className={'tip ' + (x(h) > 340 ? 'flip' : '')}>
              {point.date}
              <b>
                {point.y.toFixed(2)}
                {unit}
              </b>
              {!detail && <small>{point.n} 只股票</small>}
            </div>
          </div>
        )}
        <div className="marker" style={{ left: x(h) / 6.4 + '%', top: y(point.y) / 1.5 + '%' }} />
      </div>
      {detail && (
        <div className="history-info">
          <div className="day-value">
            <strong>{point.date}</strong>
            <span>
              收盘 <b>{amount(rows[0].prices[point.index]!)} 元</b>
            </span>
            <span>
              近 12 月派息 <b>{amount(cashAt(rows[0], point.date))} 元/股</b>
            </span>
            <span>
              股息率 <b className="accent">{pct(rows[0].yieldHistory[point.index]!)}</b>
            </span>
          </div>
          {rows[0].priceNotes?.[point.date] && (
            <p className="history-flag">
              此日行情复核提示 · {rows[0].priceNotes[point.date]}，保留新浪当日报价。
            </p>
          )}
          {userDate && (userDate < rows[0].firstDay || userDate > end.date) && (
            <p className="history-flag">
              可选日期为 {rows[0].firstDay} 至 {end.date}
            </p>
          )}
          <div className="history-actions">
            <span>
              自 {rows[0].firstDay} 起 · {rows[0].days.toLocaleString()} 个交易日
            </span>
            <input
              type="date"
              value={userDate}
              min={rows[0].firstDay}
              max={end.date}
              aria-label="定位交易日"
              title="休市日取前一个交易日，早于图表区间时切至全部历史"
              onChange={(e) => seek(e.target.value)}
            />
            <button onClick={() => exportHistory(rows[0])}>
              <Download size={14} />
              导出全历史
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const colors = ['#008f80', '#4fcabb', '#648fea', '#a4a8e9', '#f4bd60']
export function Distribution({
  rows,
  choose,
}: {
  rows: Stock[]
  choose: (i: number, industry?: string) => void
}) {
  const [sector, setSector] = useState(false)
  const [hover, setHover] = useState(-1)
  const bins = tiers.map((t) => rows.filter((s) => s.yieldRate >= t.min && s.yieldRate < t.max).length)
  const groups = Array.from(new Set(rows.map((s) => s.industry)), (name) => ({
    name,
    n: rows.filter((s) => s.industry === name).length,
  })).sort((a, b) => b.n - a.n)
  const current = hover >= 0 ? bins[hover] : rows.length
  return (
    <div className="card dist">
      <div className="trend-top">
        <h3>{sector ? '行业分布' : '股息率分布'}</h3>
        <div className="segments">
          <button className={!sector ? 'active' : ''} onClick={() => setSector(false)}>
            股息率
          </button>
          <button className={sector ? 'active' : ''} onClick={() => setSector(true)}>
            行业
          </button>
        </div>
      </div>
      {sector ? (
        <div className="sectors">
          {groups.slice(0, 5).map((g, i) => (
            <button onClick={() => choose(-1, g.name)} key={g.name}>
              <span>{g.name}</span>
              <div>
                <i style={{ width: (100 * g.n) / groups[0].n + '%', background: colors[i] }} />
              </div>
              <b>{g.n} 只</b>
            </button>
          ))}
        </div>
      ) : (
        <div className="split">
          <div className="donut">
            <svg viewBox="0 0 200 200" aria-label="股息率分档分布">
              {bins.map((n, i) => {
                if (!n) return null
                const offset = (bins.slice(0, i).reduce((a, b) => a + b, 0) / rows.length) * 100
                const radius = 83
                const gap = n === rows.length ? 0 : 0.55
                const len = (100 * n) / rows.length - gap
                return (
                  <circle
                    key={i}
                    r={radius}
                    cx="100"
                    cy="100"
                    fill="none"
                    stroke={colors[i]}
                    strokeWidth={hover === i ? 31 : 26}
                    transform="rotate(-90 100 100)"
                    pathLength={100}
                    strokeDasharray={len + ' ' + (100 - len)}
                    strokeDashoffset={-offset - gap / 2}
                    style={{ opacity: hover < 0 || hover === i ? 1 : 0.55 }}
                    onPointerEnter={() => setHover(i)}
                    onPointerLeave={() => setHover(-1)}
                    onClick={() => choose(i)}
                  />
                )
              })}
            </svg>
            <div className="center">
              <strong>{current}</strong>
              <small>{hover < 0 ? '股票总数' : pct((100 * current) / rows.length)}</small>
            </div>
          </div>
          <div className="legend">
            {tiers.map((tier, i) => (
              <button
                title="点击筛选该区间"
                className={hover === i ? 'on' : ''}
                key={tier.label}
                disabled={!bins[i]}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(-1)}
                onClick={() => choose(i)}
              >
                <i style={{ background: colors[i] }} />
                <span>{tier.label}</span>
                <strong>
                  {bins[i]}
                  <small> 只</small>
                </strong>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function Spark({ stock }: { stock: Stock }) {
  const values = stock.prices.filter((n): n is number => n !== null).slice(-30)
  const low = Math.min(...values),
    high = Math.max(...values)
  const delta = values.at(-1)! - values[0]
  const points = values
    .map((v, i) => (i * 104) / (values.length - 1) + ',' + (27 - ((v - low) / (high - low || 1)) * 24))
    .join(' ')
  return (
    <svg
      className={'spark ' + direction(delta)}
      viewBox="0 0 104 30"
      preserveAspectRatio="none"
      aria-label="近30个交易日收盘价"
    >
      <polyline
        points={points}
        strokeWidth={1.65}
        stroke="currentColor"
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}
