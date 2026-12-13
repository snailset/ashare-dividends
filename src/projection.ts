import { asOf, EventRow, pool, Stock } from './model'

export type Lot = { code: string; name: string; price: number; shares: number }
export type Position = {
  code: string
  name: string
  stock?: Stock
  shares: number
  cost: number
  lots: number[]
}
export type Payment = {
  stock: Stock
  month: number
  cash: number
  shares: number
  gross: number
  key: string
  period: string
  actual?: EventRow
  basis: EventRow[]
}

export const monthOf = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1
export const monthLabel = (n: number) => Math.floor(n / 12) + '年' + ((n % 12) + 1) + '月'
export const firstMonth = monthOf(asOf)
export function positions(lots: Lot[]) {
  const groups = new Map<string, Position>()
  lots.forEach((lot, i) => {
    const stock = pool.get(lot.code)
    const pos: Position = groups.get(lot.code) ?? {
      code: lot.code,
      name: stock?.name ?? lot.name,
      stock,
      shares: 0,
      cost: 0,
      lots: [],
    }
    pos.shares += lot.shares
    pos.cost += lot.shares * lot.price
    pos.lots.push(i)
    groups.set(lot.code, pos)
  })
  return [...groups.values()]
}
export function validLot(row: Lot) {
  return (
    row &&
    typeof row.code === 'string' &&
    /^[0369]\d{5}$/.test(row.code) &&
    typeof row.name === 'string' &&
    row.name.length > 0 &&
    row.name.length <= 36 &&
    Number.isFinite(row.price) &&
    row.price > 0 &&
    row.price <= 1000000 &&
    Number.isSafeInteger(row.shares) &&
    row.shares > 0 &&
    row.shares <= 1000000000
  )
}

function adjustedCash(s: Stock, e: EventRow) {
  // 从除权前一股出发，按同日及之后的送转折成快照日一股。
  const changes = new Map<string, number>()
  for (const x of s.events) {
    if (x.exDate >= e.exDate && x.exDate <= asOf && x.bonus)
      changes.set(x.exDate, (changes.get(x.exDate) ?? 0) + x.bonus)
  }
  return [...changes.values()].reduce((v, r) => v / (1 + r), e.cash)
}
function median(a: number[]) {
  a.sort((a, b) => a - b)
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
}
export function forecast(s: Stock, shares: number): Payment[] {
  const result: Payment[] = []
  const known = new Set<string>()
  const groups = new Map<string, EventRow[]>()
  for (const e of s.events) {
    if (e.cash <= 0) continue
    const month = monthOf(e.payDate || e.exDate)
    known.add(e.period)
    if ((e.payDate || e.exDate) > asOf) {
      if (month >= firstMonth && month < firstMonth + 12)
        result.push({
          stock: s,
          month,
          period: e.period,
          shares,
          cash: e.cash,
          gross: e.cash * shares,
          actual: e,
          basis: [],
          key: s.code + e.exDate + e.period,
        })
      continue
    }
    if (
      month > firstMonth ||
      month < firstMonth - 35 ||
      !/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(e.period)
    )
      continue
    const type = e.period.slice(5)
    const lag = month - monthOf(e.period)
    if (lag < 0 || lag > 12) continue
    groups.set(type, [...(groups.get(type) ?? []), e])
  }
  for (const [type, items] of groups) {
    const basis = items
      .slice()
      .sort((a, b) => b.period.localeCompare(a.period))
      .slice(0, 3)
    if (new Set(basis.map((e) => e.period)).size < 2) continue
    const lags = basis.map((e) => monthOf(e.payDate || e.exDate) - monthOf(e.period))
    // 众数并列用最近一期，按报告期加月间隔，可处理跨年中期分红。
    const score = (x: number) => lags.filter((v) => v === x).length
    const lag = lags.reduce((a, b) => (score(b) > score(a) ? b : a))
    const cash = Number(median(basis.map((e) => adjustedCash(s, e))).toFixed(9))
    for (let year = Number(asOf.slice(0, 4)) - 1; year <= Number(asOf.slice(0, 4)) + 1; year++) {
      const period = year + '-' + type
      const month = monthOf(period) + lag
      if (month < firstMonth || month >= firstMonth + 12 || known.has(period)) continue
      result.push({
        stock: s,
        month,
        period,
        shares,
        cash,
        gross: cash * shares,
        basis,
        key: s.code + period,
      })
    }
  }
  return result.sort((a, b) => a.month - b.month)
}
