import { useState } from 'react'
import { Cloud, LogOut, UserRound } from 'lucide-react'
import { Panel } from './panels'
import { Account, downloadDraft, offline } from './personal'
import './account.css'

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

function SignIn({ account }: { account: Account }) {
  const [register, setRegister] = useState(false)
  const { authenticate, error, setError, busy } = account
  return (
    <div className="panel-content account-body">
      <h3>{register ? '创建个人账户' : '登录红利罗盘'}</h3>
      <p>用同一账户登录，即可在不同设备查看持仓、自选和策略。</p>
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
  const { session, busy, error } = account
  const { lots, watches, plans } = session
  return (
    <div className="panel-content account-body">
      <h3>{session.user || '本地离线版'}</h3>
      <p>
        {offline ? '当前浏览器' : '服务器'}保存了 {lots.length} 笔持仓、
        {Object.keys(watches).length} 只自选、{plans.length} 个策略。
      </p>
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
            <button className="btn primary" onClick={() => downloadDraft(draft)}>下载修改副本</button>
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
