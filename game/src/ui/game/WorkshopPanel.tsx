import { useCallback, useEffect, useState } from 'react'
import { workshopFetch, workshopList, workshopPublish, workshopUrl, setWorkshopUrl, type WorkshopEntry, type WorkshopMeta } from '../../game/workshop'
import { useEscapeClose } from './useEscapeClose'
import './workshop.css'

type Mode = 'browse' | 'publish'

export function WorkshopPanel({
  mode,
  bundle,
  onClose,
  onApply,
  onToast,
  defaultAuthor,
}: {
  mode: Mode
  /** 投稿用的整图包（打开面板时由外面按当前草稿生成） */
  bundle: unknown
  onClose(): void
  onApply(text: string): void
  onToast(text: string): void
  defaultAuthor: string
}) {
  const [tab, setTab] = useState<Mode>(mode)
  const [url, setUrl] = useState(() => workshopUrl())
  const [draftUrl, setDraftUrl] = useState(() => workshopUrl())
  const [rows, setRows] = useState<WorkshopEntry[] | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [meta, setMeta] = useState<WorkshopMeta>({ name: '', author: defaultAuthor || '匿名', license: 'cc-by' })

  const refresh = useCallback(async () => {
    if (!workshopUrl()) { setRows(null); return }
    setBusy('list')
    setError('')
    try { setRows(await workshopList()) } catch (e) { setError(String((e as Error).message)) } finally { setBusy('') }
  }, [])

  useEffect(() => { void refresh() }, [refresh])
  useEscapeClose(true, onClose)

  const download = async (entry: WorkshopEntry) => {
    setBusy(entry.id)
    setError('')
    try {
      const text = await workshopFetch(entry.id)
      // 先收起面板：导入会重开本局，面板不该留在重建过程中
      onClose()
      try { onApply(text) } catch (e) { onToast(`已下载但导入失败：${String((e as Error).message)}`) }
    } catch (e) {
      setError(String((e as Error).message))
    } finally { setBusy('') }
  }

  const publish = async () => {
    setBusy('publish')
    setError('')
    try {
      const result = await workshopPublish(bundle, meta)
      onToast(result.duplicate ? '这张图工坊里已有（同内容）' : `已投稿 · 编号 ${result.id}`)
      setTab('browse')
      await refresh()
    } catch (e) {
      setError(String((e as Error).message))
    } finally { setBusy('') }
  }

  return (
    <div className="ws-mask" role="dialog" aria-label="地图工坊">
      <div className="ws-panel">
        <header className="ws-head">
          <b>地图工坊</b>
          <nav>
            <button type="button" className={tab === 'browse' ? 'is-on' : ''} onClick={() => setTab('browse')}>浏览</button>
            <button type="button" className={tab === 'publish' ? 'is-on' : ''} onClick={() => setTab('publish')}>投稿本图</button>
          </nav>
          <button type="button" className="ws-x" onClick={onClose} title="关闭">×</button>
        </header>

        {!url ? (
          <div className="ws-setup">
            <p>还没配置工坊地址。把部署好的 Worker 地址填进来（只存本机）：</p>
            <div className="ws-row">
              <input value={draftUrl} placeholder="https://cunxu-workshop.xxx.workers.dev" onChange={(e) => setDraftUrl(e.target.value)} />
              <button type="button" onClick={() => { setWorkshopUrl(draftUrl); setUrl(workshopUrl()); void refresh() }}>保存</button>
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="ws-err">
            {error}
            {/连不上|超时|拦截/.test(error) ? (
              <span className="ws-hint">
                工坊地址在当前网络打不开时，可以先用图编的「导出整图 / 导入整图」交换地图文件（存档在对方那里会一并带上）。
              </span>
            ) : null}
          </p>
        ) : null}

        {tab === 'browse' ? (
          <div className="ws-list">
            {busy === 'list' ? <p className="ws-dim">读取中…</p> : null}
            {rows && rows.length === 0 ? <p className="ws-dim">工坊里还没有图。去「投稿本图」发第一张。</p> : null}
            {(rows ?? []).map((entry) => (
              <div key={entry.id} className="ws-item">
                <div className="ws-item-main">
                  <b>{entry.name}</b>
                  <span className="ws-dim">{entry.author} · {entry.level.code || entry.level.id} · {entry.cols}×{entry.rows}{entry.license ? ` · ${entry.license}` : ''}</span>
                </div>
                <button type="button" disabled={busy === entry.id} onClick={() => void download(entry)}>{busy === entry.id ? '下载中' : '下载'}</button>
              </div>
            ))}
            <div className="ws-foot">
              <button type="button" onClick={() => void refresh()} disabled={busy === 'list'}>刷新</button>
              <button type="button" onClick={() => { setUrl(''); setDraftUrl(workshopUrl()) }}>改地址</button>
            </div>
          </div>
        ) : (
          <div className="ws-publish">
            <p className="ws-dim">投稿的是当前这一关的「地图 + 刷怪 + 天潮排程」。全自动校验，不人工审核。</p>
            <label>地图名<input value={meta.name} maxLength={40} onChange={(e) => setMeta({ ...meta, name: e.target.value })} placeholder="例如：训练场·夜潮" /></label>
            <label>作者<input value={meta.author} maxLength={24} onChange={(e) => setMeta({ ...meta, author: e.target.value })} /></label>
            <label>许可
              <select value={meta.license} onChange={(e) => setMeta({ ...meta, license: e.target.value })}>
                <option value="cc-by">CC-BY（署名）</option>
                <option value="cc-by-sa">CC-BY-SA（署名·相同方式共享）</option>
                <option value="cc0">CC0（公有领域）</option>
                <option value="all-rights-reserved">保留所有权利</option>
              </select>
            </label>
            <button type="button" className="ws-submit" disabled={busy === 'publish' || !meta.name.trim()} onClick={() => void publish()}>
              {busy === 'publish' ? '投稿中…' : '投稿'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
