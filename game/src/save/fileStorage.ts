import { TEST_BUILD } from '../buildFlags'
import { deriveProof, validProof } from './developerLock'
import { roles, roleKey, canWriteScope, officialLevel, scopeFor, testerRead, testerValue, type Role, type Scope } from './file-rules.mjs'

export type { Role } from './file-rules.mjs'
type Entries = Record<string, unknown>
type Snapshot = Record<Scope, Entries>
const empty = (): Snapshot => ({ game: {}, tester: {}, profile: {} })
const endpoint = './api/cunxu-data'
let files: Snapshot | null = null
let bundledGame: Entries = {}
let currentRole: Role = 'player'
let proof = ''
const sessionKey = 'cunxu.developer-session'
const sessionRoleKey = 'cunxu.launcher-role-choice'
let pending: Partial<Record<Scope, Entries>> = {}
let inFlight: Promise<boolean> | undefined
let status = ''
const listeners = new Set<() => void>()

export const getRole = (): Role => currentRole
export const getStorageStatus = (): string => status
export function subscribeStorageStatus(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function setStatus(next: string) {
  if (status === next) return
  status = next
  for (const listener of listeners) listener()
}
function browserStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}
function decode(text: string): unknown {
  try { return JSON.parse(text) } catch { return text }
}
function encode(key: string, value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (key === roleKey) return String(value)
  // 老存档里有些键的值本身就是 JSON 文本（T11.10 之前写进去的）。再 stringify 一次
  // 会变成「"{...}"」，读的一方 JSON.parse 出来还是个字符串 ——
  // 属性覆盖层就这样被当成空的，然后被 persist 删掉（cunxu.tunables.v1 = null）。
  if (typeof value === 'string') {
    const head = value.trim()[0]
    if (head === '{' || head === '[') return value
  }
  return JSON.stringify(value)
}
function draftKey(key: string) { return `cunxu.tester:${key}` }

export async function initializeFiles() {
  if (typeof location === 'undefined') return
  const embedded = document.getElementById('cunxu-bundled-game')
  if (embedded?.textContent) bundledGame = JSON.parse(embedded.textContent).data
  if (!embedded && location.protocol !== 'file:') {
    const response = await fetch(endpoint, { cache: 'no-store' })
    if (response.headers.get('content-type')?.startsWith('application/json')) {
      if (!response.ok) throw new Error('无法读取本地游戏目录里的数据文件。')
      files = await response.json() as Snapshot
    } else if (new URLSearchParams(location.search).has('local-files') || !import.meta.env.DEV) {
      throw new Error('请用「启动游戏.cmd」运行目录版，或双击带版本号的单文件。')
    }
  }
  if (files) window.addEventListener('beforeunload', event => {
    if (!inFlight && !Object.keys(pending).length) return
    event.preventDefault()
    event.returnValue = ''
  })
  const saved = projectStorage()?.getItem(roleKey) as Role | null
  const launcher = new URLSearchParams(location.search).get('launcher')
  if (TEST_BUILD && files && launcher && location.protocol === 'http:' && location.hostname === '127.0.0.1'
    && !sessionStorage.getItem(sessionRoleKey)) {
    const candidate: unknown = await fetch('./api/cunxu-local-developer', { headers: { 'X-Cunxu-Launcher': launcher } })
      .then(async response => response.ok ? (await response.json()).proof : '')
      .catch(() => '')
    if (typeof candidate === 'string' && await validProof(candidate)) {
      proof = candidate
      currentRole = 'developer'
      sessionStorage.setItem(sessionKey, proof)
    }
  }
  if (!proof && TEST_BUILD && saved && roles.includes(saved)) {
    if (saved !== 'developer') currentRole = saved
    else {
      const candidate = sessionStorage.getItem(sessionKey) ?? ''
      if (await validProof(candidate)) { proof = candidate; currentRole = saved }
    }
  }
  setStatus(files ? '已连接本地数据目录' : '浏览器存储 · 可导出或迁移到目录版')
}

export async function flushFiles(): Promise<boolean> {
  if (inFlight) {
    if (!(await inFlight)) return false
    return flushFiles()
  }
  if (!Object.keys(pending).length) return true
  const changes = pending
  pending = {}
  const role = currentRole
  inFlight = (async () => {
    try {
      const response = await fetch(endpoint, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(role === 'developer' ? { Authorization: 'Bearer ' + proof } : {}) },
        body: JSON.stringify({ role, changes }),
      })
      if (!response.ok) throw new Error(await response.text())
      setStatus(Object.keys(pending).length ? '正在写入本地文件…' : '本地文件已保存')
      return true
    } catch {
      for (const scope of Object.keys(changes) as Scope[]) pending[scope] = { ...changes[scope], ...pending[scope] }
      setStatus('本地文件写入失败 · 恢复启动窗口后重试')
      return false
    }
  })()
  const ok = await inFlight
  inFlight = undefined
  return ok && flushFiles()
}

let queued = false
function queueFlush() {
  setStatus('正在写入本地文件…')
  if (queued || inFlight) return
  queued = true
  queueMicrotask(() => { queued = false; void flushFiles() })
}

function read(key: string): string | null {
  const scope = scopeFor(currentRole, key)
  if (!files) {
    const local = browserStorage()
    const original = local?.getItem(key) ?? encode(key, bundledGame[key])
    if (scope !== 'tester') return original
    const draft = local?.getItem(draftKey(key)) ?? null
    return draft === null ? original : encode(key, testerRead(key, original === null ? undefined : decode(original), decode(draft), browserSnapshot().game))
  }
  const official = files.game[key]
  const value = scope === 'profile' ? files.profile[key] : scope === 'tester' ? testerRead(key, official, files.tester[key], files.game) : official
  return encode(key, value)
}

function write(key: string, text: string | null) {
  const scope = scopeFor(currentRole, key)
  if (!scope) throw new Error('当前身份无权写入此项数据')
  if (!files && scope !== 'tester') {
    const local = browserStorage()
    if (text === null) local?.removeItem(key)
    else local?.setItem(key, text)
    return
  }
  const value = text === null ? null : decode(text)
  writeEntry(scope, key, value)
}

function writeEntry(scope: Scope, key: string, value: unknown, game?: Entries) {
  if (scope === 'tester') {
    const official = game ?? files?.game ?? browserSnapshot().game
    if (!canWriteScope(currentRole, scope, key, official)) throw new Error('此项正式数据受保护')
    value = testerValue(key, value, official)
  }
  if (!files) {
    const local = browserStorage()
    const target = scope === 'tester' ? draftKey(key) : key
    const text = encode(key, value)
    if (text === null) local?.removeItem(target)
    else local?.setItem(target, text)
    return
  }
  if (value === null ? !Object.hasOwn(files[scope], key) : JSON.stringify(files[scope][key]) === JSON.stringify(value)) return
  if (value === null) delete files[scope][key]
  else files[scope][key] = value
  ;(pending[scope] ??= {})[key] = value
  queueFlush()
}

// Keep the existing map, schedule, save and editor callers synchronous. File writes are
// acknowledged separately by the local launcher and by the status in Settings.
type ProjectStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const storage: ProjectStorage = { getItem: read, setItem: write, removeItem: key => write(key, null) }
export function projectStorage(): ProjectStorage | null {
  return files || browserStorage() ? storage : null
}

export async function switchRole(role: Role, password?: string): Promise<boolean> {
  if (!TEST_BUILD || !roles.includes(role) || !(await flushFiles())) return false
  let nextProof = ''
  if (role === 'developer') {
    nextProof = await deriveProof(password ?? '')
    if (!(await validProof(nextProof))) throw new Error('开发者密码不正确。')
    sessionStorage.setItem(sessionKey, nextProof)
  }
  write(roleKey, role)
  if (!(await flushFiles())) return false
  proof = nextProof
  if (!proof) sessionStorage.removeItem(sessionKey)
  sessionStorage.setItem(sessionRoleKey, role)
  currentRole = role
  return true
}

export function exportTesterWork(): string {
  const data = files?.tester ?? browserSnapshot().tester
  return JSON.stringify({ version: 1, data }, null, 2)
}

export function isOfficialLevel(id: string): boolean {
  return officialLevel(files?.game ?? browserSnapshot().game, id)
}

export function readTesterEntry(key: string): unknown {
  const snapshot = files ?? browserSnapshot()
  return testerValue(key, snapshot.tester[key] ?? null, snapshot.game)
}

function browserSnapshot(): Snapshot {
  const snapshot = empty()
  snapshot.game = { ...bundledGame }
  const local = browserStorage()
  if (!local) return snapshot
  for (let i = 0; i < local.length; i++) {
    const key = local.key(i)!
    const testPrefix = 'cunxu.tester:'
    const scope = key.startsWith(testPrefix) ? 'tester' : scopeFor('developer', key)
    if (scope) snapshot[scope][scope === 'tester' ? key.slice(testPrefix.length) : key] = decode(local.getItem(key)!)
  }
  return snapshot
}

export function exportPortableFiles(): string {
  return JSON.stringify({ version: 1, ...(files ?? browserSnapshot()) }, null, 2)
}

function isRecord(value: unknown): value is Entries {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export async function importPortableFiles(text: string, validateParts?: (value: unknown, tester: boolean) => void): Promise<boolean> {
  if (currentRole !== 'developer') return false
  const snapshot: unknown = JSON.parse(text)
  if (!isRecord(snapshot) || snapshot.version !== 1) return false
  const existingGame = files?.game ?? browserSnapshot().game
  const game = { ...existingGame }
  const changes: Array<[Scope, string, unknown]> = []
  for (const scope of ['game', 'profile', 'tester'] as const) {
    const entries = snapshot[scope]
    if (entries === undefined) continue
    if (!isRecord(entries)) return false
    for (const [key, raw] of Object.entries(entries)) {
      if (key === roleKey || !canWriteScope('developer', scope, key, game)) continue
      if (raw === null || (!isRecord(raw) && !Array.isArray(raw) && typeof raw !== 'boolean' && typeof raw !== 'number')) return false
      const value = scope === 'tester' ? testerValue(key, raw, game) : raw
      if (key === 'cunxu.parts.v1') validateParts?.(value, scope === 'tester')
      if (scope === 'game') game[key] = value
      changes.push([scope, key, value])
    }
  }
  if (!(await flushFiles())) return false
  for (const [scope, key, value] of changes) writeEntry(scope, key, value, game)
  return flushFiles()
}
