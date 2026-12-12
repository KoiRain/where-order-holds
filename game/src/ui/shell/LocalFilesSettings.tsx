import { useRef, useState, useSyncExternalStore } from 'react'
import { confirmOptical } from '../optics/opticalNotice'
import { TEST_BUILD } from '../../buildFlags'
import { authoredPartsText, partExampleText, saveAuthoredParts, validateAuthoredParts } from '../../save/authoredParts'
import { exportPortableFiles, exportTesterWork, flushFiles, getRole, getStorageStatus, importPortableFiles, subscribeStorageStatus, switchRole, type Role } from '../../save/fileStorage'

const labels: Record<Role, string> = { player: '玩家', cheat: '作弊', tester: '测试者', developer: '开发者' }

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function LocalFilesSettings({ inGame }: { inGame?: boolean }) {
  const role = getRole()
  const status = useSyncExternalStore(subscribeStorageStatus, getStorageStatus, getStorageStatus)
  const [unlock, setUnlock] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [parts, setParts] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const canAuthor = role === 'developer' || role === 'tester'
  async function perform(action: () => Promise<boolean>, reload = false) {
    setBusy(true)
    setMessage('')
    try {
      if (!window.dispatchEvent(new Event('cunxu:save-before-reload', { cancelable: true }))) throw new Error('当前调试草稿保存失败。')
      if (!(await action())) throw new Error(getStorageStatus())
      if (reload) { location.reload(); return }
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)) }
    setBusy(false)
  }

  return <section className="sh-section">
    <h3 className="sh-section-label">身份与本地文件</h3>
    {TEST_BUILD && <div className="sh-row">
      <label className="sh-row-text" htmlFor="sh-local-role">
        <span className="sh-row-name">当前身份</span>
        {inGame && <span className="sh-row-desc">切换身份将结束当前对局并回到主菜单。</span>}
      </label>
      <select id="sh-local-role" className="sh-btn sh-btn-ghost" value={role} disabled={busy} onChange={event => {
        const next = event.currentTarget.value as Role
        setPassword('')
        setUnlock(next === 'developer')
        if (next !== 'developer') void perform(() => switchRole(next), true)
      }}>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>}
    {unlock && <form className="sh-row" onSubmit={event => {
      event.preventDefault()
      if (!busy) { void perform(() => switchRole('developer', password), true); setPassword('') }
    }}>
      <label>开发者密码 <input autoFocus type="password" autoComplete="off" required maxLength={256} value={password}
        onChange={event => setPassword(event.currentTarget.value)} /></label>
      <button className="sh-btn" disabled={busy}>解锁</button>
      <button type="button" className="sh-btn" disabled={busy} onClick={() => { setUnlock(false); setPassword(''); setMessage('') }}>取消</button>
    </form>}
    <div className="sh-row">
      <span className="sh-row-text" role="status">{message || status}</span>
      <button className="sh-btn sh-btn-ghost" type="button" disabled={busy} onClick={() => void perform(flushFiles)}>立即保存</button>
    </div>
    {canAuthor && <div className="sh-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-start' }}>
      <button className="sh-btn sh-btn-ghost" type="button" disabled={busy} onClick={() => setParts(parts === null ? authoredPartsText() : null)}>配件 JSON</button>
      <button className="sh-btn sh-btn-ghost" type="button" disabled={busy} onClick={() => download('tester-work.json', exportTesterWork())}>导出测试作品</button>
      {role === 'developer' && <>
        <button className="sh-btn sh-btn-ghost" type="button" disabled={busy} onClick={() => download('存序无终-迁移.json', exportPortableFiles())}>导出迁移包</button>
        <button className="sh-btn sh-btn-ghost" type="button" disabled={busy} onClick={() => file.current?.click()}>导入迁移包</button>
        <input ref={file} className="sh-file-input" type="file" accept="application/json" onChange={async event => {
          const selected = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (selected && await confirmOptical('导入会覆盖迁移包包含的同名条目，并重新打开游戏。继续？')) {
            void perform(async () => {
              if (!(await importPortableFiles(await selected.text(), validateAuthoredParts))) throw new Error('迁移包无效或写入失败。')
              return true
            }, true)
          }
        }} />
      </>}
    </div>}
    {parts !== null && <div>
      <textarea aria-label="配件定义 JSON" value={parts} disabled={busy} onChange={event => setParts(event.currentTarget.value)} rows={9} style={{ width: '100%', fontFamily: 'monospace' }} />
      <button className="sh-btn sh-btn-ghost" type="button" disabled={busy || parts.trim() !== '[]'} onClick={() => setParts(partExampleText())}>填入配件样例</button>
      <button className="sh-btn sh-btn-ghost" type="button" disabled={busy} onClick={() => void perform(() => { saveAuthoredParts(parts); return flushFiles() }, true)}>保存并重新载入</button>
    </div>}
  </section>
}
