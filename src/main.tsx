import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  Wallet,
  Clock3,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Download,
  LayoutGrid,
  ListFilter,
  Search,
  SlidersHorizontal,
  Star,
  X,
  BookmarkPlus,
  Layers3,
} from 'lucide-react'
import {
  amount,
  asOf,
  data,
  groupOptions,
  direction,
  download,
  empty,
  expiryText,
  Filter,
  industries,
  labels,
  matches,
  pct,
  Plan,
  pool,
  signed,
  Stock,
  stocks,
  tiers,
} from './model'
import { Distribution, Spark, Trend } from './charts'
import { Details, Editor, Help, Library, ownershipOptions, Panel, Select, Source } from './panels'
import './style.css'
import './panels.css'
import { Portfolio } from './portfolio'
import { usePersonal } from './personal'
import { AccountButton, AccountPanel, MigrationPrompt } from './account'
import './portfolio.css'

type Sort = 'name' | 'price' | 'change' | 'yieldRate' | 'ttm' | 'times' | 'pe' | 'streak'
type Section = '攒股吃息' | '看板' | '自选' | '日历'
type Overlay = '策略筛选' | '策略库' | '个股详情' | '数据说明' | null
const size = 20

function Calendar({ open }: { open: (s: Stock) => void }) {
  const events = stocks
    .flatMap((s) => s.events.filter((e) => e.cash > 0).map((e) => ({ e, s })))
    .sort((a, b) => b.e.exDate.localeCompare(a.e.exDate))
  const months = Array.from(
    new Set(events.filter(({ e }) => e.exDate <= asOf).map(({ e }) => e.exDate.slice(0, 7))),
  )
  const [month, setMonth] = useState(months[0])
  const table = (list: typeof events) => (
    <div className="scroll">
      <table className="cal-table">
        <thead>
          <tr>
            <th>除息日</th>
            <th>股票</th>
            <th>股权登记日</th>
            <th>每股派息（税前）</th>
            <th>来源</th>
          </tr>
        </thead>
        <tbody>
          {list.map(({ s, e }, i) => (
            <tr key={i}>
              <td>{e.exDate}</td>
              <td>
                <button onClick={() => open(s)}>
                  {s.name}
                  <small>{s.code}</small>
                </button>
              </td>
              <td>{e.recordDate || '—'}</td>
              <td>{amount(e.cash)} 元</td>
              <td>
                <Source event={e} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  const next = events.filter(({ e }) => e.exDate > asOf).reverse()
  return (
    <>
      <section className="card list">
        <div className="tablehead">
          <h3>
            已公告待除息 <em>{next.length} 笔</em>
          </h3>
        </div>
        {next.length ? table(next) : <div className="empty">当前快照中没有待除息记录</div>}
      </section>
      <section className="card list">
        <div className="tablehead">
          <h3>历史除息</h3>
          <select value={month} aria-label="月份" onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        {table(events.filter(({ e }) => e.exDate <= asOf && e.exDate.startsWith(month)))}
      </section>
    </>
  )
}

function App() {
  const [newCode, setNewCode] = useState('')
  const account = usePersonal()
  const { lots, watches, plans } = account.session
  const [section, setSection] = useState<Section>('看板')
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [stock, setStock] = useState<Stock>(stocks[0])
  const [draft, setDraft] = useState<Plan>({ name: '', filter: empty })
  const [filter, setFilter] = useState(empty)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<Sort>('yieldRate')
  const [asc, setAsc] = useState(false)
  const invest = section === '攒股吃息'
  const watch = section === '自选',
    calendar = section === '日历'
  const basket = useMemo(() => (watch ? stocks.filter((s) => watches[s.code]) : stocks), [watch, watches])
  const dropped = Object.keys(watches).filter((k) => !pool.has(k))
  const rows = useMemo(
    () =>
      basket
        .filter(
          (s) =>
            matches(s, filter) &&
            (s.name + s.code).toLowerCase().includes(search.replace(/\s/g, '').toLowerCase()),
        )
        .sort((a, b) => {
          const x = a[sort] ?? -Infinity,
            y = b[sort] ?? -Infinity
          return (
            (asc ? 1 : -1) * (typeof x === 'string' ? x.localeCompare(String(y), 'zh') : x - Number(y)) ||
            a.code.localeCompare(b.code)
          )
        }),
    [basket, filter, search, asc, sort],
  )
  function toggle(s: Pick<Stock, 'code' | 'name'>) {
    const next = { ...watches }
    if (next[s.code]) delete next[s.code]
    else next[s.code] = s.name
    void account.save('watches', next)
  }
  function apply(f: Filter) {
    setFilter(f)
    setPage(1)
    setOverlay(null)
  }
  function navigate(s: Section) {
    if ((s === '自选' || s === '攒股吃息') && !account.ready()) return
    setNewCode('')
    setSection(s)
    setSearch('')
    apply(empty)
    setSort('yieldRate')
    setAsc(false)
  }
  function open(s: Stock) {
    setStock(s)
    setOverlay('个股详情')
  }
  function edit(p?: Plan) {
    setDraft(p || { name: '', filter: empty })
    setOverlay('策略筛选')
  }
  async function save(f: Filter, name?: string) {
    if (name) {
      const next = [{ name, filter: f }, ...plans.filter((p) => p.name !== draft.name)]
      if (!(await account.save('plans', next))) return
    }
    apply(f)
  }
  function head(title: string, k: Sort) {
    const Icon = k === sort ? (asc ? ArrowUp : ArrowDown) : ArrowUpDown
    return (
      <th aria-sort={k === sort ? (asc ? 'ascending' : 'descending') : 'none'}>
        <button
          className={k === sort ? 'sorted' : ''}
          onClick={() => {
            setSort(k)
            setAsc(k === sort ? !asc : k === 'name')
            setPage(1)
          }}
        >
          {title}
          <Icon size={13} />
        </button>
      </th>
    )
  }
  const pages = Math.ceil(rows.length / size)
  const current = Math.min(pages || 1, page)
  const lead = data.representatives
    .slice(0, 6)
    .map((k) => pool.get(k)!)
    .filter(Boolean)
  const pagesToShow = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (p) => pages <= 7 || p === 1 || p === pages || Math.abs(p - current) <= 1,
  )
  const advanced = labels({ ...filter, industry: '', owner: '' })
  const count = Object.keys(watches).length
  const showEmpty = watch && !basket.length
  const actions = (
    <div className="actions">
      <button className="btn" onClick={() => download(rows)} disabled={!rows.length}>
        <Download />
        导出 CSV
      </button>
      <button className="btn primary" onClick={() => edit({ name: '', filter })}>
        <SlidersHorizontal />
        策略筛选{labels(filter).length > 0 && ' · ' + labels(filter).length}
      </button>
    </div>
  )
  const help = () => setOverlay('数据说明')
  return (
    <>
      <header>
        <div className="wrap header">
          <button className="logo" onClick={() => navigate('看板')}>
            <img src="./logo.svg" width="34" height="34" alt="" />
            红利罗盘
          </button>
          <nav>
            <button onClick={() => navigate('看板')} className={section === '看板' ? 'active' : ''}>
              <LayoutGrid />
              股息看板
            </button>
            <button onClick={() => navigate('自选')} className={watch ? 'active' : ''}>
              <Star />
              我的自选{count > 0 && <em>{count}</em>}
            </button>
            <button onClick={() => navigate('攒股吃息')} className={invest ? 'active' : ''}>
              <Wallet />
              攒股吃息
            </button>
            <button onClick={() => navigate('日历')} className={calendar ? 'active' : ''}>
              <CalendarDays />
              分红日历
            </button>
            <button onClick={() => setOverlay('策略库')}>
              <Layers3 />
              策略库
            </button>
          </nav>
          <div className="utility">
            <span>
              <i />
              收盘数据 <b>{asOf}</b>
            </span>
            <button onClick={help} aria-label="数据说明">
              <CircleHelp />
              <span>数据说明</span>
            </button>
            <AccountButton account={account} />
          </div>
        </div>
      </header>
      <main className="wrap">
        <MigrationPrompt account={account} />
        {invest ? (
          <Portfolio
            busy={account.busy}
            key={newCode}
            initialCode={newCode}
            clearCode={() => setNewCode('')}
            open={open}
            lots={lots}
            save={(next) => account.save('lots', next)}
          />
        ) : (
          <>
            <div className="title">
              <div className="heading">
                <h1>{calendar ? '分红日历' : watch ? '我的自选' : 'A 股高股息看板'}</h1>
                <span className="index-label">
                  {watch ? count + ' 只自选' : '综合股票池 · ' + stocks.length + ' 只'}
                </span>
              </div>
              {!calendar && !showEmpty && actions}
            </div>
            {watch && dropped.length > 0 && (
              <div className="chips">
                已调出样本，暂停更新（点击移除）
                {dropped.map((code) => (
                  <button key={code} disabled={account.busy} onClick={() => toggle({ code, name: watches[code] })}>
                    {watches[code]} {code}
                    <X size={13} />
                  </button>
                ))}
              </div>
            )}
            {calendar ? (
              <Calendar open={open} />
            ) : showEmpty ? (
              <section className="card empty">
                <BookmarkPlus />
                <h3>自选列表为空</h3>
                <p>在股票列表点击星标，集中跟踪你关心的公司。</p>
                <button className="btn primary" onClick={() => navigate('看板')}>
                  去看板选股
                </button>
              </section>
            ) : (
              <>
                {!watch && !search && !labels(filter).length && (
                  <section className="card leaders" aria-label="行业代表股速览">
                    <button className="all-leaders" onClick={() => apply({ ...empty, group: 'featured' })}>
                      行业代表股 <ChevronRight size={15} />
                    </button>
                    <div className="shortcuts">
                      {lead.map((s) => (
                        <button key={s.code} onClick={() => open(s)} title={s.name + ' · 近 12 个月股息率'}>
                          {s.name} <b>{pct(s.yieldRate)}</b>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {!!rows.length && (
                  <div className="charts">
                    <Trend rows={rows} explain={help} />
                    <Distribution
                      rows={rows}
                      choose={(i, industry) => {
                        if (industry) apply({ ...filter, industry })
                        else {
                          const t = tiers[i]
                          apply({
                            ...filter,
                            min: t.min ? String(t.min) : '',
                            high: Number.isFinite(t.max) ? String(t.max) : '',
                          })
                        }
                      }}
                    />
                  </div>
                )}
                <section className="card list">
                  <div className="tablehead">
                    <h3>
                      {watch ? '自选股票' : '股票列表'} <em>{rows.length} 只</em>
                    </h3>
                    <div className="controls">
                      <label className="search">
                        <Search size={16} />
                        <input
                          value={search}
                          placeholder="搜索名称或代码"
                          aria-label="搜索名称或代码"
                          onChange={(e) => {
                            setSearch(e.target.value)
                            setPage(1)
                          }}
                        />
                        {search && (
                          <button
                            aria-label="清除搜索"
                            onClick={() => {
                              setSearch('')
                              setPage(1)
                            }}
                          >
                            <X size={15} />
                          </button>
                        )}
                      </label>
                      <Select
                        label="全部来源"
                        value={filter.group || ''}
                        choices={groupOptions}
                        change={(group) => apply({ ...filter, group })}
                      />
                      <Select
                        label="全部行业"
                        choices={industries}
                        value={filter.industry}
                        change={(industry) => apply({ ...filter, industry })}
                      />
                      <Select
                        label="企业性质"
                        choices={ownershipOptions}
                        value={filter.owner}
                        change={(owner) => apply({ ...filter, owner })}
                      />
                      <Select
                        label="股息率不限"
                        choices={[...new Set(['3', '4', '5', '6', '8', filter.min].filter(Boolean))].map(
                          (k) => [k, '≥ ' + k + '%'],
                        )}
                        value={filter.min}
                        change={(min) => apply({ ...filter, min, high: '' })}
                      />
                    </div>
                  </div>
                  {(advanced.length > 0 || filter.owner || filter.industry) && (
                    <div className="chips">
                      <ListFilter size={16} />
                      {labels(filter).map((label) => (
                        <span key={label}>{label}</span>
                      ))}
                      <button onClick={() => apply(empty)}>
                        清空筛选
                        <X size={13} />
                      </button>
                    </div>
                  )}
                  <div className="scroll">
                    <table className="stock-table">
                      <thead>
                        <tr>
                          <th aria-label="自选"></th>
                          {head('股票名称', 'name')}
                          <th>行业</th>
                          <th>企业性质</th>
                          {head('收盘价', 'price')}
                          {head('涨跌幅', 'change')}
                          {head('股息率 TTM', 'yieldRate')}
                          {head('每股派息', 'ttm')}
                          {head('市盈率 TTM', 'pe')}
                          <th>近 30 日走势</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.slice((current - 1) * size, current * size).map((s) => (
                          <tr key={s.code} onClick={() => open(s)}>
                            <td>
                              <button
                                className={'favorite ' + (watches[s.code] ? 'yes' : '')}
                                aria-label={(watches[s.code] ? '移除自选' : '加入自选') + s.name}
                                aria-pressed={!!watches[s.code]}
                                disabled={account.busy}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  toggle(s)
                                }}
                              >
                                <Star size={18} fill={watches[s.code] ? 'currentColor' : 'none'} />
                              </button>
                            </td>
                            <td>
                              <button className="company">
                                {s.name}
                                <small>{s.code}</small>
                              </button>
                            </td>
                            <td>{s.industry}</td>
                            <td>
                              <span
                                className={
                                  'tag ' +
                                  (s.ownership === '央企'
                                    ? 'central'
                                    : s.ownership.includes('国企')
                                      ? 'local'
                                      : s.ownership === '民企'
                                        ? 'private'
                                        : 'other')
                                }
                                title={s.ownershipRaw}
                              >
                                {s.ownership}
                              </span>
                            </td>
                            <td>{s.price.toFixed(2)}</td>
                            <td className={direction(s.change)}>{signed(s.change)}%</td>
                            <td className="yield">
                              {expiryText(s) && (
                                <span className="clock" title={expiryText(s)}>
                                  <Clock3 size={14} />
                                </span>
                              )}
                              {pct(s.yieldRate)}
                            </td>
                            <td title={'近12个月每股派息 ' + amount(s.ttm) + ' 元'}>{s.ttm.toFixed(4)}</td>
                            <td>{s.pe?.toFixed(2) ?? '—'}</td>
                            <td>
                              <Spark stock={s} />
                            </td>
                            <td>
                              <ChevronRight size={16} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!rows.length ? (
                    <div className="empty">
                      <Search />
                      <h3>没有匹配的股票</h3>
                      <button
                        className="btn"
                        onClick={() => {
                          apply(empty)
                          setSearch('')
                        }}
                      >
                        重置搜索与筛选
                      </button>
                    </div>
                  ) : (
                    <div className="pagination">
                      <span>
                        共 {rows.length} 只 · 每页 {size} 只
                      </span>
                      <div>
                        <button
                          disabled={current <= 1}
                          aria-label="上一页"
                          onClick={() => setPage(current - 1)}
                        >
                          <ChevronLeft size={16} />
                        </button>
                        {pagesToShow.map((p, i) => (
                          <span key={p} className="page-link">
                            {i > 0 && pagesToShow[i - 1] < p - 1 && <span aria-hidden="true">…</span>}
                            <button className={current === p ? 'active' : ''} onClick={() => setPage(p)}>
                              {p}
                            </button>
                          </span>
                        ))}
                        <button
                          disabled={current >= pages}
                          aria-label="下一页"
                          onClick={() => setPage(current + 1)}
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}
        <footer>
          近 12 个月股息率按除息日和税前派息计算。历史分红不代表未来收益。
          <button onClick={help}>数据来源与口径</button>
        </footer>
      </main>
      {overlay && (
        <Panel key={overlay} title={overlay} close={() => setOverlay(null)} wide={overlay === '个股详情'}>
          {overlay === '个股详情' ? (
            <Details
              busy={account.busy}
              s={stock}
              hold={() => {
                if (!account.ready()) return
                navigate('攒股吃息')
                setNewCode(stock.code)
                window.scrollTo(0, 0)
              }}
              following={!!watches[stock.code]}
              toggle={() => toggle(stock)}
            />
          ) : overlay === '策略筛选' ? (
            <Editor busy={account.busy} initial={draft} rows={basket} existing={plans} apply={save} />
          ) : overlay === '策略库' ? (
            <Library
              busy={account.busy}
              plans={plans}
              edit={(p) => {
                navigate('看板')
                edit(p)
              }}
              remove={(p) => account.save('plans', plans.filter((x) => x !== p))}
              apply={(f) => {
                navigate('看板')
                apply(f)
              }}
            />
          ) : (
            <Help />
          )}
        </Panel>
      )}
      <AccountPanel account={account} onLogout={() => navigate('看板')} />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
