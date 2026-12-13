// 工坊客户端：列表 / 取图 / 投稿。
//
// 地址来源（优先级从高到低）：localStorage 里手填的 > 构建时写死的。
// 部署自己的 Worker 之后，把地址填进 WORKSHOP_URL 或在工坊面板里填一次即可。
export const WORKSHOP_URL_KEY = 'cunxu.workshop.url'
export const WORKSHOP_URL = ''

/** 公网上线前先锁住工坊：作者还没买域名，`*.workers.dev` 在国内被 DNS 污染 */
export const WORKSHOP_LOCKED = true
export const WORKSHOP_LOCK_TEXT = '作者尚未购买域名，先使用导入导出功能分享吧！'

export function workshopUrl(): string {
  try {
    const saved = localStorage.getItem(WORKSHOP_URL_KEY)
    if (saved) return saved.replace(/\/+$/, '')
  } catch { /* 隐私模式忽略 */ }
  return WORKSHOP_URL.replace(/\/+$/, '')
}

export function setWorkshopUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '')
    if (clean) localStorage.setItem(WORKSHOP_URL_KEY, clean)
    else localStorage.removeItem(WORKSHOP_URL_KEY)
  } catch { /* ignore */ }
}

export interface WorkshopEntry {
  id: string
  name: string
  author: string
  license: string
  level: { id: string; code: string; name: string }
  cols: number
  rows: number
  tiles: number
  size: number
  createdAt: string
}

export interface WorkshopMeta {
  name: string
  author: string
  license: string
}

/**
 * 工坊的连接都要有超时：`*.workers.dev` 在国内会被 DNS 污染，
 * 浏览器默认要等很久才失败；8 秒收不掉就让玩家看到可操作的提示。
 */
async function request(url: string, init?: RequestInit, ms = 8000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    const aborted = (error as Error)?.name === 'AbortError'
    throw new Error(aborted ? '工坊连接超时：这个地址在你的网络里可能被拦截' : '工坊连不上：网络被拦截或地址写错了')
  } finally {
    clearTimeout(timer)
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const base = workshopUrl()
  if (!base) throw new Error('还没配置工坊地址')
  const response = await request(base + path, init)
  const text = await response.text()
  let body: unknown = null
  try { body = text ? JSON.parse(text) : null } catch { body = null }
  if (!response.ok) {
    const message = (body as { error?: string } | null)?.error
    throw new Error(message || `工坊返回 ${response.status}`)
  }
  return body as T
}

export async function workshopList(): Promise<WorkshopEntry[]> {
  const data = await call<{ maps?: WorkshopEntry[] }>('/v1/index')
  return Array.isArray(data?.maps) ? data.maps : []
}

/** 取整图包原文（交给导入流程解析，不在客户端二次加工） */
export async function workshopFetch(id: string): Promise<string> {
  const base = workshopUrl()
  if (!base) throw new Error('还没配置工坊地址')
  const response = await request(`${base}/v1/maps/${id}`)
  if (!response.ok) throw new Error(`下载失败：${response.status}`)
  return response.text()
}

export async function workshopPublish(bundle: unknown, meta: WorkshopMeta): Promise<{ id: string; duplicate: boolean }> {
  return call<{ id: string; duplicate: boolean }>('/v1/maps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bundle, meta }),
  })
}
