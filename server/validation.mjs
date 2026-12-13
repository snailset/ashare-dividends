// 输入与浏览器现有的 Lot、Plan 和 Filter 类型一致。历史上缺失的筛选项按“不限”处理。
export class StoreError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'StoreError'
    this.status = status
  }
}

function check(condition, message) {
  if (!condition) throw new StoreError(400, message)
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value, max) {
  return typeof value === 'string' && value.isWellFormed() && value.length <= max
}

function code(value) {
  return typeof value === 'string' && /^[0369]\d{5}$/.test(value)
}

function lot(row) {
  check(record(row), '持仓格式错误。')
  const { code: symbol, name, price, shares } = row
  check(code(symbol) && text(name, 36) && name.trim(), '持仓代码或名称无效。')
  check(Number.isFinite(price) && price > 0 && price <= 1000000, '持仓价格无效。')
  check(Number.isSafeInteger(shares) && shares > 0 && shares <= 1000000000, '持仓股数无效。')
  return { code: symbol, name, price, shares }
}

const defaultFilter = {
  group: '', min: '', high: '', industry: '', owner: '', maxPe: '', maxPb: '',
  years: '', minTimes: '', positive: false, excludeExpiry: false,
}

function filter(input) {
  check(record(input) && Object.keys(input).every(k => Object.hasOwn(defaultFilter, k)),
    '策略筛选字段无效。')
  const f = { ...defaultFilter, ...input }
  check(typeof f.positive === 'boolean' && typeof f.excludeExpiry === 'boolean', '策略开关值无效。')
  check([f.group, f.industry, f.owner].every(v => text(v, 128)), '策略来源或分类无效。')
  for (const key of ['min', 'high', 'maxPe', 'maxPb', 'years', 'minTimes']) {
    const raw = f[key]
    if (raw === '') continue
    check(text(raw, 64) && /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw),
      '策略数值格式错误。')
    const value = Number(raw)
    const integer = key === 'years' || key === 'minTimes'
    const limit = key === 'years' ? 5 : key === 'minTimes' ? 100 : 99999
    check(value >= 0 && value <= limit && (!integer || Number.isInteger(value)),
      '策略数值超出允许范围。')
  }
  check(!f.high || Number(f.high) > Number(f.min), '最高股息率需大于最低股息率。')
  return f
}

export function validate(input) {
  check(record(input) && Number.isSafeInteger(input.revision) && input.revision >= 0,
    '请重新加载当前数据版本。')
  check(Array.isArray(input.lots) && record(input.watches) && Array.isArray(input.plans),
    '请提供完整的持仓、自选和策略。')
  const lots = input.lots.map(lot)
  const watches = {}
  for (const [symbol, name] of Object.entries(input.watches)) {
    check(code(symbol) && text(name, 36) && name.trim(), '自选代码或名称无效。')
    watches[symbol] = name
  }
  const names = new Set()
  const plans = input.plans.map(plan => {
    check(record(plan) && text(plan.name, 24) && plan.name.trim(), '策略名称无效。')
    const name = plan.name.trim()
    check(!names.has(name), '策略名称重复。')
    names.add(name)
    return { name, filter: filter(plan.filter) }
  })
  return { lots, watches, plans }
}
