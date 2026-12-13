import { ReactNode, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  ExternalLink,
  Plus,
  Save,
  Star,
  Trash2,
  X,
  ShieldCheck,
  Pencil,
} from 'lucide-react'
import {
  amount,
  asOf,
  data,
  direction,
  empty,
  expiryText,
  EventRow,
  Filter,
  industries,
  groupOptions,
  sourceNames,
  labels,
  matches,
  owners,
  pct,
  period,
  Plan,
  presets,
  signed,
  start,
  Stock,
  stocks,
  ttmEvent,
} from './model'
import { Trend } from './charts'

export function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ArrowUpRight size={14} />
    </a>
  )
}

export function Panel({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = prev
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="drawer">
        <div className="panel-top">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X size={21} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Select({
  label,
  value,
  choices,
  change,
}: {
  label: string
  value: string
  choices: (string | [string, string])[]
  change: (value: string) => void
}) {
  return (
    <div className={'select ' + (value ? 'chosen' : '')}>
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        <option value="">{label}</option>
        {choices.map((v) =>
          Array.isArray(v) ? (
            <option value={v[0]} key={v[0]}>
              {v[1]}
            </option>
          ) : (
            <option key={v}>{v}</option>
          ),
        )}
      </select>
      <ChevronRight size={14} />
    </div>
  )
}
export const ownershipOptions = ['国企', ...owners]
type Apply = (f: Filter, name?: string) => void
export function Editor({
  busy,
  initial,
  rows,
  apply,
  existing,
}: {
  busy: boolean
  initial: Plan
  rows: Stock[]
  apply: Apply
  existing: Plan[]
}) {
  const [f, setF] = useState(initial.filter)
  const [name, setName] = useState(initial.name)
  const [saving, setSaving] = useState(!!initial.name)
  const field = (k: keyof Filter) => (v: string | boolean) => setF((old) => ({ ...old, [k]: v }))
  const number = (k: keyof Filter, label: string, unit = '', limit = 99999, step = 'any') => (
    <label>
      {label}
      <div className="numeric">
        <input
          type="number"
          min={0}
          step={step}
          max={limit}
          placeholder="不限"
          value={String(f[k])}
          onChange={(e) => field(k)(e.target.value)}
        />
        {unit}
      </div>
    </label>
  )
  const count = rows.filter((s) => matches(s, f)).length
  const conflict = existing.some((p) => p.name === name.trim() && p.name !== initial.name)
  const wrong = !!f.high && Number(f.high) <= Number(f.min)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        apply(f, saving ? name.trim() : undefined)
      }}
      className="editor"
    >
      <div className="panel-content">
        <h3>股息与分红</h3>
        <div className="fields">
          {number('min', '最低股息率（含）', '%')}
          {number('high', '最高股息率（不含）', '%')}
          {number('years', '连续分红至少', '年', 5, '1')}
          {number('minTimes', '近 12 个月至少分红', '笔', 100, '1')}
        </div>
        <p className="hint">连续年数按最近 5 个完整自然年的除息记录计算。同日不同报告期的分红分笔统计。</p>
        <label className="check">
          <input
            type="checkbox"
            checked={f.excludeExpiry}
            onChange={(e) => field('excludeExpiry')(e.target.checked)}
          />
          排除未来 30 天内有分红移出统计区间的股票
        </label>
        <h3>公司属性</h3>
        <div className="fields">
          <label>
            所在行业
            <Select label="全部行业" value={f.industry} choices={industries} change={field('industry')} />
          </label>
          <label>
            企业性质
            <Select label="全部性质" value={f.owner} choices={ownershipOptions} change={field('owner')} />
          </label>
        </div>
        <div className="fields group-field">
          <label>
            股票池来源
            <Select label="全部来源" choices={groupOptions} value={f.group || ''} change={field('group')} />
          </label>
        </div>
        <p className="hint">国企包括央企、地方国企及其他国企，按东方财富 F10 机构性质归类。</p>
        <h3>估值</h3>
        <div className="fields">
          {number('maxPe', '市盈率上限 · TTM', '倍')}
          {number('maxPb', '市净率上限 · PB', '倍')}
        </div>
        <p className="hint">设置上限时，仅保留对应估值指标大于零的股票。</p>
        <label className="check">
          <input
            type="checkbox"
            checked={f.positive}
            onChange={(e) => field('positive')(e.target.checked)}
          />
          仅保留滚动市盈率为正的股票
        </label>
        <div className="save">
          <label className="check">
            <input type="checkbox" checked={saving} onChange={(e) => setSaving(e.target.checked)} />
            保存到策略库
          </label>
          {saving && (
            <input
              type="text"
              placeholder="为策略命名"
              required
              maxLength={24}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </div>
        {conflict && saving && <p className="error">已有同名策略，请换一个名称。</p>}
        {wrong && <p className="error">最高股息率需大于最低股息率。</p>}
      </div>
      <div className="panel-actions">
        <button type="button" className="text-button" onClick={() => setF(empty)}>
          清空条件
        </button>
        <button className="btn primary" disabled={wrong || (saving && (busy || !name.trim() || conflict))}>
          {saving ? <Save /> : <Check />}
          {saving ? (busy ? '保存中…' : '保存并应用') : '应用筛选'} · {count} 只
        </button>
      </div>
    </form>
  )
}

export function Library({
  busy,
  plans,
  remove,
  edit,
  apply,
}: {
  busy: boolean
  plans: Plan[]
  remove: (p: Plan) => void
  edit: (p?: Plan) => void
  apply: Apply
}) {
  const [del, setDel] = useState('')
  const item = (p: Plan, custom: boolean) => (
    <div className="plan" key={p.name}>
      <div className="flex">
        <h3>{p.name}</h3>
        {custom && (
          <div className="actions">
            <button className="icon" aria-label="编辑策略" onClick={() => edit(p)}>
              <Pencil size={16} />
            </button>
            <button className="icon" aria-label="删除策略" onClick={() => setDel(p.name)}>
              <Trash2 size={16} />
            </button>
          </div>
        )}
      </div>
      <p>{labels(p.filter).join(' · ') || '全部股票'}</p>
      {custom && del === p.name ? (
        <div className="flex">
          <button onClick={() => setDel('')}>取消删除</button>
          <button
            className="error"
            disabled={busy}
            onClick={() => {
              remove(p)
              setDel('')
            }}
          >
            {busy ? '保存中…' : '确认删除'}
          </button>
        </div>
      ) : (
        <div className="flex">
          <span>匹配 {stocks.filter((s) => matches(s, p.filter)).length} 只</span>
          <button className="text-button" onClick={() => apply(p.filter)}>
            在看板应用 <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  )
  return (
    <div className="panel-content">
      <div className="flex">
        <h3>我的策略</h3>
        <button className="btn primary" onClick={() => edit()}>
          <Plus />
          新建策略
        </button>
      </div>
      {plans.length ? (
        plans.map((p) => item(p, true))
      ) : (
        <p className="hint">还没有保存的策略。创建后，每次查看都会按最新快照重新筛选。</p>
      )}
      <h3>示例策略</h3>
      {presets.map((p) => item(p, false))}
    </div>
  )
}

export function Source({ event: e }: { event: EventRow }) {
  return <Link href={e.announcement || e.source}>{e.announcement ? '公告' : '明细'}</Link>
}

export function Details({
  busy,
  s,
  following,
  toggle,
  hold,
}: {
  s: Stock
  busy: boolean
  following: boolean
  toggle: () => void
  hold: () => void
}) {
  const [only, setOnly] = useState(false)
  const [goal, setGoal] = useState('5')
  const events = only ? s.events.filter(ttmEvent) : s.events
  const [full, setFull] = useState(false)
  const first = Number(s.firstDay.slice(0, 4))
  const year = Number(asOf.slice(0, 4))
  const annual = Array.from({ length: year - first + 1 }, (_, i) => {
    const y = year - i
    const rows = s.events.filter((e) => e.exDate.startsWith(y + '-') && e.exDate <= asOf)
    let cash = 0
    for (const d of [...new Set(rows.map((e) => e.exDate))].sort()) {
      const group = rows.filter((e) => e.exDate === d)
      cash = (cash + group.reduce((a, e) => a + e.cash, 0)) / (1 + group.reduce((a, e) => a + e.bonus, 0))
    }
    return { y, cash }
  })
  const bars = full ? annual : annual.slice(0, 6).reverse()
  const max = Math.max(...bars.map((v) => v.cash), 0.001)
  const symbol = (s.code[0] === '6' ? 'sh' : s.code[0] === '9' ? 'bj' : 'sz') + s.code
  return (
    <div className="panel-content detail">
      <div className="flex">
        <div>
          <h2>
            {s.name}
            <small>{s.code}</small>
          </h2>
          <div className="meta">
            {s.industry} · {s.ownershipRaw}
          </div>
        </div>
        <div className="stock-actions">
          <button className={'btn ' + (following ? 'following' : '')} disabled={busy} onClick={toggle}>
            <Star fill={following ? 'currentColor' : 'none'} />
            {following ? '已自选' : '加入自选'}
          </button>
          <button className="btn primary" disabled={busy} onClick={hold}>
            <Plus />
            添加持仓
          </button>
        </div>
      </div>
      <div className="member-links">
        {s.tracked && <span>长期跟踪</span>}
        {s.representative && <span>行业代表股</span>}
        {s.indexes.map((id) => (
          <span key={id}>{sourceNames.get(id)}</span>
        ))}
      </div>
      {s.code === '600989' && (
        <p className="hint">差异化分红按公告中普通中小股东适用的每股税前金额统计。</p>
      )}
      <div className="facts">
        {[
          ['TTM 股息率', pct(s.yieldRate)],
          ['收盘价', s.price.toFixed(2)],
          ['每股派息', amount(s.ttm) + ' 元'],
          ['近 12 个月', s.times + ' 笔'],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <div className="calc">
        {amount(s.ttm)} 元 ÷ {s.price.toFixed(2)} 元 × 100% = {pct(s.yieldRate)}
        <br />
        {start}（不含）至 {asOf}（含），税前按除息日计。
      </div>
      {expiryText(s) && <p className="expiry-note">{expiryText(s)}</p>}
      <Trend rows={[s]} detail />
      <div className="brief">
        <div>
          日涨跌幅 <b className={direction(s.change)}>{signed(s.change)}%</b>
        </div>
        <div>
          市盈率 TTM <b>{s.pe?.toFixed(2) ?? '—'}</b>
        </div>
        <div>
          市净率 <b>{s.pb?.toFixed(2) ?? '—'}</b>
        </div>
      </div>
      <div className="goal">
        <label>
          目标股息率{' '}
          <input type="number" min="0" step=".1" value={goal} onChange={(e) => setGoal(e.target.value)} /> %
        </label>
        <div>
          对应股价{' '}
          <b>{Number(goal) > 0 && s.ttm > 0 ? ((s.ttm * 100) / Number(goal)).toFixed(2) + ' 元' : '—'}</b>
        </div>
      </div>
      <p className="hint">按当前近 12 个月派息额不变试算。分红滚出窗口或新分红实施后，结果会变化。</p>
      <div className="flex">
        <h3>
          历史每股派息 <small>元 · 按除息自然年</small>
        </h3>
        {annual.length > 6 && (
          <button className="accent" onClick={() => setFull(!full)}>
            {full ? '收起' : '全部 ' + annual.length + ' 年'}
          </button>
        )}
      </div>
      <div className={full ? 'annual all-years' : 'annual'}>
        {bars.map(({ y, cash }) => (
          <div key={y} title={y + '年 ' + amount(cash) + ' 元'}>
            <span>{Number(cash.toFixed(4))}</span>
            <i style={{ height: (cash / max) * 68 + 'px' }} />
            <small>
              {y}
              {y === year ? '*' : ''}
            </small>
          </div>
        ))}
      </div>
      <p className="hint">* 今年截至 {asOf}。同年送转按该年末或快照日的股本折算。</p>
      <div className="flex">
        <h3>分红明细</h3>
        <label className="check">
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
          仅计入 TTM
        </label>
      </div>
      <div className="event-scroll">
        <table className="events">
          <thead>
            <tr>
              <th>除息日</th>
              <th>报告期</th>
              <th>每股派息</th>
              <th>状态</th>
              <th>来源</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e, i) => (
              <tr key={i}>
                <td>{e.exDate}</td>
                <td>{period(e.period)}</td>
                <td>
                  {amount(e.cash)}
                  {e.bonus > 0 && ' · 送转' + e.bonus + '股'}
                </td>
                <td className={ttmEvent(e) ? 'accent' : ''}>
                  {e.exDate > asOf ? '待除息' : ttmEvent(e) ? '计入' : '历史'}
                </td>
                <td>
                  <Source event={e} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!events.length && <p className="hint">这个期间没有现金分红。</p>}
      </div>
      <h3>公司资料</h3>
      <div className="info">
        <p>控股股东　{s.holder || '未提供'}</p>
        <p>实际控制人　{s.controller || '未提供'}</p>
        <p>企业性质按机构分类展示，与控制权认定分列。</p>
      </div>
      <div className="sources">
        <Link href={s.source}>公司资料</Link>
        <Link href={'https://quote.eastmoney.com/' + symbol + '.html'}>股票行情</Link>
        <Link
          href={
            'https://vip.stock.finance.sina.com.cn/corp/go.php/vISSUE_ShareBonus/stockid/' +
            s.code +
            '.phtml'
          }
        >
          新浪分红记录
        </Link>
      </div>
    </div>
  )
}

export function Help() {
  const total = stocks.reduce((a, s) => a + s.times, 0)
  return (
    <div className="panel-content info">
      <div className="verified">
        <ShieldCheck />
        已核对 {stocks.length} 只股票收盘价、{total} 笔 TTM 现金分红
      </div>
      <h3>样本与时间</h3>
      <p>
        {data.universeDate} 的 7 个红利指数合并去重后有{' '}
        {stocks.filter((s) => s.indexes.some((k) => k !== '000300')).length} 只。另筛查沪深 300 中股息率达到{' '}
        {data.threshold}% 的股票，并保留 {data.representatives.length}{' '}
        只行业代表股供长期比较。多项入选的股票只计一次。
      </p>
      <p>
        “多指数入选”指至少进入两个红利指数。行业代表股是人工整理的跨行业观察名单，可能低于筛选门槛。指数归属与企业性质采用不同分类。需要固定股息率门槛时，可在列表中直接筛选。
      </p>
      <div className="source-grid">
        {data.sources.map((item) => (
          <Link key={item.id} href={item.url}>
            {item.name} · {item.id}
          </Link>
        ))}
      </div>
      <p>以上链接下载官网最新成分表，可能与快照日期不同。</p>
      <p>
        收盘日为 {asOf}。快照生成于 {data.generated.slice(0, 16).replace('T', ' ')}
        （北京时间）。数据更新后刷新页面即可查看新快照。
      </p>
      <h3>股息率怎么算</h3>
      <p>
        以除息日为准，汇总 {start} 之后至 {asOf}{' '}
        当天已除息的税前每股现金分红，除以当日不复权收盘价。送转股只调整每股口径，未除息的公告不计入。临时或特别派息也会计入。
      </p>
      <p>
        趋势图按当前样本与筛选结果回算各交易日的滚动股息率中位数，缺少当日行情的股票不计入该日。图中变动为百分点。分布区间含下限、不含上限，使用未四舍五入的数据筛选。
      </p>
      <p>
        每只股票从自身上市日开始，最早可查至 {data.since}。图中每一点只取当天往前 12
        个月已除息的每股派息，除以该日不复权收盘价。上市未满一年按已有记录计算。停牌日不补价，日期定位会落在前一个有行情的交易日。
      </p>
      <p>
        老代码衔接同一证券，经历重组的早期数据可能属于前身公司。历史行情以新浪日线为主，参考腾讯、搜狐纠错。2026-12-11
        的存档中有 3,600
        条早期报价未获两处一致支持，个股曲线和导出表中有相应提示。部分早期分红记录只有资料页，未取得原公告。
      </p>
      <p>股息率旁的时钟表示从快照日算起 30 个自然日内，有旧分红将不再计入。点击股票可查看日期和金额。</p>
      <h3>来源与校验</h3>
      {data.verifiedPDFs && (
        <p>
          本期 {total} 笔派息已核对 {data.verifiedPDFs} 份巨潮资讯实施公告。同一份公告可能包含多个报告期。
        </p>
      )}
      <p>
        腾讯收盘价与新浪财经或东方财富日线交叉核对。东方财富分红送配与新浪分红配股逐笔比对，并依据巨潮资讯的实施公告补充已确认的漏项。点击股票名称可查看原始公告和计算明细。
      </p>
      <p>
        行业与企业性质来自东方财富
        F10，央企含中央金融企业。部分公司没有实际控制人，企业性质标签仅反映数据源的机构分类。
      </p>
      <h3>自选和策略</h3>
      <p>
        {location.protocol === 'file:'
          ? '离线版数据保存在当前浏览器。'
          : '登录后，持仓、自选和策略保存在服务器。可在“我的账户”迁移旧的浏览器数据。'}
        导出 CSV
        包含筛选后的所有分页。自选股调出指数后会保留代码提醒，不再提供新行情。
      </p>
      <div className="sources">
        <a
          href="https://www.csindex.com.cn/#/indices/family/detail?indexCode=000922"
          target="_blank"
          rel="noreferrer"
        >
          中证指数 <ExternalLink size={14} />
        </a>
        <Link href="https://data.eastmoney.com/yjfp/">分红送配</Link>
        <Link href="https://www.cninfo.com.cn/">巨潮资讯</Link>
      </div>
      <p>历史分红不代表未来收益。请以最新上市公司公告为准。</p>
    </div>
  )
}
