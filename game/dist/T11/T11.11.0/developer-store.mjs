// 本机开发者存档：Terry 在图编 / 选关里改的一切（地图、属性、刷怪、排程、关卡表）
// 都往这一份文件里写，新版打包时**整份**复制过去，不再跨版本合并。
//
// 为什么要有它：
//   · 以前按 mtime 把几份旧存档深合并 → 「删掉的东西」会被旧版补回来，
//     Terry 在 T11.9.26 删掉的两条天潮标题就这么又冒出来了；
//   · 现在只有一份权威文件：谁最后写、就以谁为准，删除也算修改。
//
// 位置（可用 CUNXU_DEVELOPER_DIR 覆盖，测试用）：
//   Windows : %LOCALAPPDATA%\cunxu\developer-data.json
//   macOS/Linux: $XDG_DATA_HOME/cunxu 或 ~/.local/share/cunxu
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function storeDir() {
  if (process.env.CUNXU_DEVELOPER_DIR) return process.env.CUNXU_DEVELOPER_DIR
  if (process.platform === 'win32') {
    return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'cunxu')
  }
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'cunxu')
}

export const storeFile = () => join(storeDir(), 'developer-data.json')

const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function parseDoc(text) {
  const parsed = JSON.parse(String(text).replace(/^\uFEFF/, ''))
  if (!record(parsed) || parsed.version !== 1 || !record(parsed.data)) return null
  return { data: parsed.data }
}

/** 读权威存档；不存在或坏掉都返回 null（坏掉不留半份） */
export function readStore() {
  const file = storeFile()
  if (!existsSync(file)) return null
  try {
    return parseDoc(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** 整份写入：先写临时文件再改名，旧的留一份 .bak */
export function writeStore(data) {
  const dir = storeDir()
  mkdirSync(dir, { recursive: true })
  const file = storeFile()
  if (existsSync(file)) {
    try { copyFileSync(file, `${file}.bak`) } catch { /* 备份失败不挡写入 */ }
  }
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify({ version: 1, data }, null, 2) + '\n', { flag: 'w' })
  renameSync(temp, file)
  return file
}
