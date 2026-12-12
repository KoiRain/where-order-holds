import { createServer } from 'node:http'
import { readFileSync, writeFileSync, renameSync, mkdirSync, realpathSync } from 'node:fs'
import { extname, resolve, relative, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { devVerifier, canWriteScope, testerValue, roles } from './file-rules.mjs'
import { readStore, writeStore, storeFile } from './developer-store.mjs'

const api = '/api/cunxu-data'
export const documents = { game: 'game-data.json', profile: 'profile.json', tester: 'tester-work.json' }
const maxBody = 32 * 1024 * 1024
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' }
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * 开发者存档（game 作用域）以本机权威文件为准：
 * 你在任何一版目录里改过，之后开哪一版都是这份最新数据；没有权威文件才读目录里那份。
 */
function readData(folder, scope) {
  if (scope === 'game') {
    const store = readStore()
    if (store) return store.data
  }
  const path = resolve(folder, documents[scope])
  try {
    const result = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    if (result.version !== 1 || !record(result.data)) throw new Error(`数据格式错误 ${path}`)
    return result.data
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

function writeData(folder, scope, data) {
  const path = resolve(folder, documents[scope])
  const temp = `${path}.${process.pid}.tmp`
  mkdirSync(folder, { recursive: true })
  writeFileSync(temp, JSON.stringify({ version: 1, data }, null, 2) + '\n', { flag: 'w' })
  renameSync(temp, path)
  // 开发者改动同时落进本机权威存档：新版打包直接整份照抄，不用再跨版本猜
  if (scope === 'game') {
    try { writeStore(data) } catch (error) { console.error(`权威存档写入失败：${error.message}（${storeFile()}）`) }
  }
}

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body)
}

function validDeveloperProof(proof) {
  return /^[a-f0-9]{64}$/.test(proof ?? '')
    && timingSafeEqual(createHash('sha256').update(proof).digest(), Buffer.from(devVerifier, 'hex'))
}

async function patch(request, response, folder) {
  if (request.headers.origin !== `http://${request.headers.host}` || !request.headers['content-type']?.startsWith('application/json')) {
    return send(response, 403, { error: '只接受本地游戏页面的写入' })
  }
  const chunks = []
  let length = 0
  for await (const chunk of request) {
    length += chunk.length
    if (length > maxBody) return send(response, 413, { error: '文件过大' })
    chunks.push(chunk)
  }
  let prepared
  try {
    const { role, changes } = JSON.parse(Buffer.concat(chunks))
    if (!roles.includes(role) || !record(changes)) throw new Error('无效的身份或数据')
    if (role === 'developer') {
      const match = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.authorization ?? '')
      if (!validDeveloperProof(match?.[1])) {
        return send(response, 403, { error: '请先解锁开发者身份' })
      }
    }
    let official = readData(folder, 'game')
    const scopes = ['game', 'profile', 'tester']
    if (Object.keys(changes).some(scope => !scopes.includes(scope))) throw new Error('数据分区无效')
    prepared = scopes.filter(scope => Object.hasOwn(changes, scope)).map(scope => {
      const entries = changes[scope]
      if (!Object.hasOwn(documents, scope) || !record(entries)) throw new Error('数据分区无效')
      const data = readData(folder, scope)
      for (const [key, value] of Object.entries(entries)) {
        if (!canWriteScope(role, scope, key, official)) throw new Error(`当前身份无权写入 ${key}`)
        if (value === null) delete data[key]
        else data[key] = scope === 'tester' ? testerValue(key, value, official) : value
      }
      if (scope === 'game') official = data
      return [scope, data]
    })
  } catch (error) { return send(response, 400, { error: error.message }) }
  for (const [scope, data] of prepared) writeData(folder, scope, data)
  return send(response, 200, { ok: true })
}

export async function serveData(request, response, dataFolder) {
  try {
    if (!/^127\.0\.0\.1:\d+$/.test(request.headers.host ?? '')) return send(response, 403, { error: '仅限本机访问' })
    if (request.method === 'PATCH') return await patch(request, response, dataFolder)
    if (request.method === 'GET') {
      const data = Object.fromEntries(Object.keys(documents).map(scope => [scope, readData(dataFolder, scope)]))
      return send(response, 200, data)
    }
    return send(response, 405, { error: '不支持的方法' })
  } catch (error) {
    console.error(error.message)
    return send(response, 500, { error: error.message })
  }
}

export function createLocalServer(root, dataFolder = resolve(root, 'data'), launcher) {
  const realRoot = realpathSync(root)
  return createServer(async (request, response) => {
    try {
      if (!/^127\.0\.0\.1:\d+$/.test(request.headers.host ?? '')) return send(response, 403, { error: '仅限本机访问' })
      const url = new URL(request.url, 'http://127.0.0.1')
      const path = decodeURIComponent(url.pathname)
      if (launcher && request.method === 'GET') {
        if (path === '/api/cunxu-window' && url.searchParams.get('launcher') === launcher.token) {
          return launcher.connect(response)
        }
        if (path === '/api/cunxu-local-developer' && request.headers['x-cunxu-launcher'] === launcher.token) {
          return send(response, 200, { proof: launcher.proof })
        }
      }
      if (path === api) return await serveData(request, response, dataFolder)
      if (request.method !== 'GET' || !/^\/(?:index\.html|(?:assets|audio)\/[a-z0-9_./% \p{L}-]+)?$/iu.test(path)) return send(response, 404, { error: '文件不存在' }, 'text/plain')
      const resolved = realpathSync(resolve(realRoot, '.' + (path === '/' ? '/index.html' : path)))
      const subpath = relative(realRoot, resolved)
      if (subpath !== 'index.html' && !['assets', 'audio'].includes(subpath.split(sep)[0])) return send(response, 404, '文件不存在', 'text/plain')
      return send(response, 200, readFileSync(resolved), mime[extname(resolved)] ?? 'application/octet-stream')
    } catch (error) {
      if (error.code === 'ENOENT' && !request.url.startsWith(api)) return send(response, 404, '文件不存在', 'text/plain')
      console.error(error.message)
      return send(response, 500, { error: error.message })
    }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const base = dirname(fileURLToPath(import.meta.url))
  const root = process.argv[2] ? resolve(process.argv[2]) : base
  const token = randomBytes(24).toString('hex')
  let proof = ''
  try {
    const candidate = readFileSync(resolve(root, 'developer.local'), 'utf8').trim()
    if (validDeveloperProof(candidate)) proof = candidate
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not read the local developer session.')
  }
  const windows = new Set()
  let shutdown
  const server = createLocalServer(root, undefined, {
    token, proof,
    connect(response) {
      clearTimeout(shutdown)
      windows.add(response)
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
      response.write(': connected\n\n')
      response.once('close', () => {
        windows.delete(response)
        // A refresh briefly closes the stream before the new page connects.
        if (windows.size === 0) shutdown = setTimeout(() => server.close(), 4000)
      })
    },
  })
  server.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}/?local-files&launcher=${token}`
    console.log(`The launcher closes after the last game window closes.\n${url}`)
    if (process.platform === 'win32' && !process.env.CUNXU_NO_BROWSER) {
      const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' })
      browser.on('error', () => console.log('Open the URL above in your browser.'))
    }
  })
}
