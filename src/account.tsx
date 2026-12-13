import { useState } from 'react'
import { ArrowRight, CheckCircle2, Cloud, Download, LogOut, Upload, UserRound } from 'lucide-react'
import { Panel } from './panels'
import {
  Account, downloadPersonal, hasRecords, offline, parsePersonal, Personal,
} from './personal'
import './account.css'

function summary(data: Personal) {
  return data.lots.length + ' 笔持仓、' + Object.keys(data.watches).length + ' 只自选、' +
    data.plans.length + ' 个策略'
}

export function AccountButton({ account }: { account: Account }) {
  const { busy, error, failure, session, setOpen } = account
  const label = offline ? '离线数据' : session.user ? '我的账户' : '登录'
  const sync = busy ? 'saving' : error || failure ? 'error' : offline ? 'local' : session.user ? 'saved' : 'guest'
  const state = busy ? '同步中' : error || failure ? '请检查' : offline ? '离线' : session.user ? '已同步' : ''
  return (
    <button
      className="account-trigger"
      aria-label={label}
      title={[session.user || label, state].filter(Boolean).join(' · ')}
      data-sync={sync}
      disabled={busy}
      onClick={() => setOpen(true)}
    >
      {session.user ? <Cloud /> : <UserRound />}
      <span>{session.user || label}</span>
      {session.user && <small>{state}</small>}
    </button>
  )
}

export function MigrationPrompt({ account }: { account: Account }) {
  if (!account.prompt) return null
  const { browser } = account
  return (
    <section className="account-prompt" aria-label="浏览器数据迁移">
      <span>{browser.error || '此浏览器有 ' + summary(browser.data) + '，可合并到当前账户。'}</span>
      <button className="text-button" onClick={() => account.setOpen(true)}>
        查看并迁移 <ArrowRight size={15} />
      </button>
      <button onClick={account.dismiss}>稍后再说</button>
    </section>
  )
}

function SignIn({ account }: { account: Account }) {
  const [register, setRegister] = useState(false)
  const { authenticate, error, setError, busy, browser } = account
  return (
    <div className="panel-content account-body">
      <h3>{register ? '创建个人账户' : '登录红利罗盘'}</h3>
      <p>用同一账户登录，即可在不同设备查看持仓、自选和策略。</p>
      {hasRecords(browser.data) && <p className="account-tip">此浏览器保存过个人数据。登录后可确认迁移，原记录会保留。</p>}
      <form onSubmit={(e) => {
        e.preventDefault()
        const body = new FormData(e.currentTarget)
        void authenticate(register ? 'register' : 'login', {
          username: String(body.get('username')).trim(), password: body.get('password'),
        })
      }}>
        <label>用户名
          <input name="username" autoComplete="username" minLength={2} maxLength={32} required
            placeholder="2 至 32 个字符" autoCapitalize="none" spellCheck={false} />
        </label>
        <label>密码
          <input name="password" type="password" required minLength={8} maxLength={128}
            placeholder="至少 8 个字符" autoComplete={register ? 'new-password' : 'current-password'} />
        </label>
        {location.protocol === 'http:' && (
          <p>当前连接为 HTTP。请仅在可信网络使用，并设置独立密码。</p>
        )}
        {error && <p role="alert" className="error">{error}</p>}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? '请稍候…' : register ? '注册并登录' : '登录'}
        </button>
        <button type="button" className="text-button" disabled={busy}
          aria-label={register ? '切换到登录' : '切换到注册'}
          onClick={() => { setRegister(!register); setError('') }}>
          {register ? '已有账户，去登录' : '还没有账户？注册'}
        </button>
      </form>
    </div>
  )
}

function AccountDetails({ account, onLogout }: { account: Account; onLogout: () => void }) {
  const { session, browser, migrate, busy, error, setError, notice, migrated } = account
  const [file, setFile] = useState<Personal>()
  const [reviewAgain, setReviewAgain] = useState(false)
  const review = file || ((!migrated || reviewAgain) && hasRecords(browser.data) ? browser.data : null)
  async function load(source: File) {
    setFile(undefined)
    setError('')
    try {
      if (source.size > 8 * 1024 * 1024) return setError('文件过大，请选择不超过 8 MiB 的个人数据文件。')
      const data = JSON.parse(await source.text())
      const parsed = parsePersonal(data)
      if (data.version !== 1 || !hasRecords(parsed)) throw Error()
      setFile(parsed)
    } catch {
      setError('请选择“导出个人数据”生成的完整 JSON 文件。单独的持仓备份请在“攒股吃息”中导入。')
    }
  }
  return (
    <div className="panel-content account-body">
      <h3>{session.user || '本地离线版'}</h3>
      <p>{offline ? '当前浏览器' : '服务器'}保存了 {summary(session)}。</p>
      <div className="account-actions">
        <button className="btn" disabled={busy || !hasRecords(session)} onClick={() => downloadPersonal(session)}>
          <Download /> 导出个人数据
        </button>
        {!offline && (
          <label className="btn">
            <Upload size={17} /> 导入个人数据
            <input type="file" accept=".json" disabled={busy} onChange={(e) => {
              const source = e.target.files?.[0]
              e.target.value = ''
              if (source) void load(source)
            }} />
          </label>
        )}
      </div>
      <p>导出的文件包含持仓、自选和策略，请妥善保管。{offline ? '可在网站登录后导入。' : '导入前可核对数量。'}</p>
      {notice && !file && !reviewAgain && <p className="account-tip" role="status"><CheckCircle2 size={16} /> {notice}</p>}
      {!offline && browser.error && <p className="error" role="alert">{browser.error}</p>}
      {!offline && review && (
        <div className="account-review">
          <h3>{file ? '迁移 JSON 文件' : '迁移浏览器数据'}</h3>
          <p>将 {summary(review)} 合并到 <strong>{session.user}</strong>。</p>
          <p>
            同一股票、价格和股数的持仓保留两边较多的批次数。自选按代码合并。同名策略若条件不同，两份都保留。
            迁移不会删除原始记录。
          </p>
          <div className="account-actions">
            <button className="btn primary" disabled={busy} onClick={async () => {
              if (await migrate(review)) { setFile(undefined); setReviewAgain(false) }
            }}>确认迁移</button>
            <button className="btn" disabled={busy} onClick={() => {
              if (file) setFile(undefined)
              else { account.dismiss(); account.setOpen(false) }
            }}>{file ? '取消导入' : '稍后再说'}</button>
          </div>
        </div>
      )}
      {!offline && hasRecords(browser.data) && !file && (
        <div className="account-actions">
          {migrated && !reviewAgain && (
            <button className="text-button" disabled={busy} onClick={() => setReviewAgain(true)}>
              再次核对浏览器数据
            </button>
          )}
          <button className="text-button" onClick={() => downloadPersonal(browser.data)}>导出浏览器旧数据</button>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {!offline && (
        <button className="account-logout" disabled={busy} onClick={async () => {
          if (await account.authenticate('logout', {})) onLogout()
        }}>
          <LogOut size={16} /> 退出登录
        </button>
      )}
    </div>
  )
}

export function AccountPanel({ account, onLogout }: { account: Account; onLogout: () => void }) {
  if (account.failure) {
    const { message, draft } = account.failure
    return (
      <Panel title="未能确认保存" close={() => account.setFailure(undefined)}>
        <div className="panel-content account-body">
          <p className="error" role="alert">{message}</p>
          <p>页面仍显示上一次保存的记录。可先下载包含本次修改的副本，再重新载入核对。</p>
          <div className="account-actions">
            <button className="btn primary" onClick={() => downloadPersonal(draft)}>下载修改副本</button>
            <button className="btn" onClick={() => location.reload()}>重新载入</button>
            <button className="btn" onClick={() => account.setFailure(undefined)}>返回</button>
          </div>
        </div>
      </Panel>
    )
  }
  if (!account.open) return null
  const signedIn = offline || !!account.session.user
  return (
    <Panel title={offline ? '离线数据' : signedIn ? '我的账户' : '登录与注册'}
      close={() => { if (!account.busy) account.setOpen(false) }}>
      {signedIn ? <AccountDetails account={account} onLogout={onLogout} /> : <SignIn account={account} />}
    </Panel>
  )
}
