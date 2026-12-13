export type EventRow = {
  exDate: string
  recordDate: string | null
  payDate?: string | null
  cash: number
  bonus: number
  period: string
  source: string
  announcement?: string
}
export type Stock = {
  indexes: string[]
  representative: boolean
  tracked: boolean
  firstDay: string
  listingDate: string
  days: number
  priceNotes: Record<string, string>
  cashSteps: [string, number][]
  name: string
  code: string
  price: number
  priceSource: string
  change: number
  pe: number | null
  pb: number | null
  industry: string
  ownership: string
  ownershipRaw: string
  controller: string | null
  holder: string | null
  source: string
  ttm: number
  yieldRate: number
  times: number
  annual: number[]
  streak: number
  events: EventRow[]
  prices: (number | null)[]
  yieldHistory: (number | null)[]
}
type Data = {
  verifiedPDFs?: number
  asOf: string
  start: string
  since: string
  dates: string[]
  stocks: Stock[]
  universeDate: string
  sources: { id: string; name: string; size: number; url: string }[]
  representatives: string[]
  threshold: number
  generated: string
}
declare global {
  interface Window {
    DIVIDENDS: Data
  }
}
export const data = window.DIVIDENDS
if (!data) {
  const message = '行情快照加载失败，请刷新重试或检查 snapshot.js 是否可访问。'
  document.getElementById('root')!.textContent = message
  throw new Error(message)
}
export const { stocks, asOf, dates, start } = data
export const pool = new Map(stocks.map((s) => [s.code, s]))
export const sourceNames = new Map(data.sources.map((item) => [item.id, item.name]))
export const groupOptions: [string, string][] = [
  ...(stocks.some((s) => s.tracked) ? [['tracked', '长期跟踪'] as [string, string]] : []),
  ['featured', '行业代表股'],
  ['multiple', '多指数入选'],
  ['blue', '沪深300 ≥ ' + data.threshold + '%'],
  ...data.sources.filter((i) => i.id !== '000300').map((i) => [i.id, i.name] as [string, string]),
]
export function matchesGroup(s: Stock, group?: string) {
  if (!group) return true
  if (group === 'tracked') return s.tracked
  if (group === 'featured') return s.representative
  if (group === 'multiple') return s.indexes.filter((k) => k !== '000300').length >= 2
  if (group === 'blue') return s.indexes.includes('000300') && s.yieldRate >= data.threshold
  return s.indexes.includes(group)
}
export const industries = [...new Set(stocks.map((s) => s.industry))].sort((a, b) =>
  a.localeCompare(b, 'zh'),
)
export const owners = [...new Set(stocks.map((s) => s.ownership))].sort((a, b) => a.localeCompare(b, 'zh'))
export const pct = (n: number) => n.toFixed(2) + '%'
export const signed = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2)
export const direction = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : 'neutral')
export const amount = (n: number) => n.toFixed(9).replace(/0+$/, '').replace(/\.$/, '')
export const ttmEvent = (e: EventRow) => e.cash > 0 && e.exDate > start && e.exDate <= asOf
// 以自然年为界。闰日派息要到次年 3 月 1 日才落在窗口外。
const deadline = new Date(asOf)
deadline.setUTCDate(deadline.getUTCDate() + 30)
const deadlineDate = deadline.toISOString().slice(0, 10)
const expiring = new Map(
  stocks.map((s) => [
    s.code,
    s.events.filter(ttmEvent).flatMap((e) => {
      const day = new Date(e.exDate)
      day.setUTCFullYear(day.getUTCFullYear() + 1)
      const expiry = day.toISOString().slice(0, 10)
      return expiry <= deadlineDate ? [{ ...e, expiry }] : []
    }),
  ]),
)
export function expiryText(s: Stock) {
  return (expiring.get(s.code) ?? [])
    .map(
      (e) =>
        e.exDate + ' 的每股 ' + amount(e.cash) + ' 元分红自 ' + e.expiry + ' 起不再计入近 12 个月股息。',
    )
    .join(' ')
}
export const period = (p: string) =>
  p.endsWith('-12-31')
    ? p.slice(0, 4) + ' 年度'
    : p.endsWith('-06-30')
      ? p.slice(0, 4) + ' 中期'
      : p.endsWith('-03-31')
        ? p.slice(0, 4) + ' 一季度'
        : p.endsWith('-09-30')
          ? p.slice(0, 4) + ' 三季度'
          : p
export const tiers = [
  { label: '6% 及以上', min: 6, max: Infinity },
  { label: '5% – 6%', min: 5, max: 6 },
  { label: '4% – 5%', min: 4, max: 5 },
  { label: '3% – 4%', min: 3, max: 4 },
  { label: '低于 3%', min: 0, max: 3 },
]
export const empty = {
  group: '',
  min: '',
  high: '',
  industry: '',
  owner: '',
  maxPe: '',
  maxPb: '',
  years: '',
  minTimes: '',
  positive: false,
  excludeExpiry: false,
}
export type Filter = typeof empty
export type Plan = { name: string; filter: Filter }
export const presets: Plan[] = [
  { name: '高息国企', filter: { ...empty, owner: '国企', min: '5', positive: true } },
  { name: '低估值与持续分红', filter: { ...empty, min: '4', years: '5', maxPb: '1', maxPe: '12' } },
  { name: '多次派息', filter: { ...empty, min: '4', minTimes: '2', years: '3' } },
]
export function matches(s: Stock, f: Filter) {
  return (
    matchesGroup(s, f.group) &&
    (!f.excludeExpiry || !expiring.get(s.code)?.length) &&
    (!f.industry || s.industry === f.industry) &&
    (!f.owner ||
      (f.owner === '国企'
        ? ['央企', '地方国企', '其他国企'].includes(s.ownership)
        : s.ownership === f.owner)) &&
    s.yieldRate >= Number(f.min) &&
    (!f.high || s.yieldRate < Number(f.high)) &&
    (!f.maxPe || (!!s.pe && s.pe > 0 && s.pe <= Number(f.maxPe))) &&
    (!f.maxPb || (!!s.pb && s.pb > 0 && s.pb <= Number(f.maxPb))) &&
    (!f.positive || (s.pe ?? 0) > 0) &&
    s.streak >= Number(f.years) &&
    s.times >= Number(f.minTimes)
  )
}
export function labels(f: Filter) {
  return [
    groupOptions.find((g) => g[0] === f.group)?.[1],
    f.industry,
    f.owner,
    f.min && '股息率 ≥ ' + f.min + '%',
    f.high && '股息率 < ' + f.high + '%',
    f.maxPe && '0 < PE ≤ ' + f.maxPe,
    f.maxPb && '0 < PB ≤ ' + f.maxPb,
    f.years && '连续分红 ≥ ' + f.years + ' 年',
    f.minTimes && '近 12 个月 ≥ ' + f.minTimes + ' 笔',
    f.excludeExpiry ? '30 天内无分红移出' : '',
    f.positive && !f.maxPe ? 'PE 为正' : '',
  ].filter(Boolean) as string[]
}
export function download(rows: Stock[]) {
  const cells = [
    [
      '代码',
      '名称',
      '行业',
      '企业性质',
      '实控人',
      '所属指数',
      '行业代表股',
      '收盘日',
      '收盘价(元)',
      '日涨跌幅',
      'TTM股息率',
      'TTM每股派息(元)',
      'TTM分红笔数',
      'PE(TTM)',
      'PB',
      '近5完整自然年连续派息年数',
      '30天内移出提示',
      '计入的除息日与每股派息(元)',
    ],
    ...rows.map((s) => [
      '\t' + s.code,
      s.name,
      s.industry,
      s.ownershipRaw,
      s.controller,
      s.indexes.map((k) => sourceNames.get(k)).join(' / '),
      s.representative ? '是' : '否',
      asOf,
      s.price,
      pct(s.change),
      pct(s.yieldRate),
      s.ttm,
      s.times,
      s.pe,
      s.pb,
      s.streak,
      expiryText(s),
      s.events
        .filter(ttmEvent)
        .map((e) => e.exDate + ' ' + e.cash)
        .join(' / '),
    ]),
  ]
  const csv = cells
    .map((r) => r.map((x) => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(','))
    .join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = '红利罗盘_' + asOf + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

export function cashAt(s: Stock, day: string) {
  let lo = 0,
    hi = s.cashSteps.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (s.cashSteps[mid][0] <= day) lo = mid + 1
    else hi = mid
  }
  return lo ? s.cashSteps[lo - 1][1] : 0
}

export function exportHistory(s: Stock) {
  const rows = ['交易日,不复权收盘价(元),当日近12月每股税前派息(元),当日股息率(%),历史行情复核提示']
  dates.forEach((d, i) => {
    if (s.prices[i] !== null)
      rows.push([d, s.prices[i], cashAt(s, d), s.yieldHistory[i], s.priceNotes?.[d] ?? ''].join(','))
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  a.download = s.code + '_' + s.name + '_每日股息率_' + asOf + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
