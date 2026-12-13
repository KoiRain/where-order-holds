// 游戏和构造台共用这一份；经典脚本入口保留本地文件绑定模式。
;(() => {
// 游戏、构造台和同步脚本共用。内置键用配件 id；改显示名不会让类型或机制掉线。
const BUILTIN = Object.freeze({
  "pmw7l65tfk5l": {"name": "高压激光束","kind": "field","launch": ["arc","singularity","prism","beam"],"channel": "beam","body": ["beam","prism"],"socket": ["sensor","scope"],"mount": "optic"},
  "pmw7kum00g64": {"name": "集束电流","kind": "field","channel": "arc","socket": ["sensor","scope"]},
  "pmw7ktxz4yzd": {"name": "等离子体","kind": "modifier","body": ["arc","beam","prism"],"socket": ["sensor","scope"]},
  "pmw7k4t6twrw": {"name": "序流","kind": "adapter","axisPower": true,"launch": ["prism","beam"],"channel": "inherit","body": ["arrow","heavy","pellet","oil","net","arc","beam","prism","singularity"],"socket": ["aim","sensor","scope"]},
  "pmw7k46wzdb8": {"name": "投石机","kind": "launcher","launch": ["heavy","oil"],"mount": "thrower","socket": ["control"]},
  "pmw7k27qifkm": {"name": "重石","kind": "payload","channel": "heavy","body": ["heavy"],"socket": ["sensor","aim","scope"]},
  "pmw7jz0zi6ts": {"name": "连发","kind": "modifier","shape": "burst","body": ["arrow","heavy","pellet","oil","net","arc","beam","prism"],"relay": true,"socket": ["aim","sensor","scope"]},
  "pmw7jyup2oap": {"name": "抑制器","kind": "attachment","attach": "scope"},
  "pmw7jx3d7wfs": {"name": "多发","kind": "modifier","shape": "multishot","body": ["arrow","heavy","pellet","oil","net","arc","beam","prism"],"relay": true,"socket": ["aim","sensor","scope"]},
  "pmw7jsjy2x82": {"name": "属性晶核-低能","kind": "attachment","attach": "core","attachClass": "件"},
  "pmw7ju8g55qu": {"name": "属性晶核-高能","kind": "modifier","body": ["arrow","heavy","pellet"],"attach": "core","socket": ["sensor","scope"]},
  "pmw7jqpl79g8": {"name": "蕴能晶体","kind": "modifier","body": ["arc","beam","prism"],"socket": ["sensor","scope"]},
  "pmw7jopnij6t": {"name": "穿透","kind": "modifier","body": ["arrow","heavy","pellet","arc","beam","prism"],"relay": true,"socket": ["aim","sensor","scope"]},
  "pmw7jl8ajkas": {"name": "分裂","kind": "modifier","shape": "split","body": ["arrow","heavy","pellet","arc","beam","prism"],"relay": true,"fork": true,"socket": ["aim","sensor","scope"]},
  "pmw7jjv4rntq": {"name": "弹道追踪-持续","kind": "attachment","attach": "aim"},
  "pmw7ipn70df1": {"name": "弹道追踪-单次","kind": "attachment","attach": "aim"},
  "pmw7ioe2gh0g": {"name": "反曲","kind": "attachment","attach": "string"},
  "pmw7ilwblm7u": {"name": "钢珠","kind": "payload","channel": "pellet","attach": "fragment"},
  "pmw7ilkbqbgp": {"name": "火药","kind": "attachment","attach": "powder"},
  "pmw7ihu4y1hz": {"name": "装药弹头","kind": "modifier","body": ["arrow","pellet","heavy"],"socket": ["powder","fragment","core","sensor","aim","scope"]},
  "pmw7ihbbxve2": {"name": "制式基座","kind": "support","socket": ["sentry"]},
  "pmw7iglaf0iv": {"name": "训练基座","kind": "support"},
  "pmw7ifu1x8zc": {"name": "制式长弦","kind": "launcher","launch": ["arrow"],"mount": "bow","socket": ["string","control"]},
  "pmw7ifa76li8": {"name": "训练皮筋","kind": "launcher","launch": ["arrow"],"mount": "bow"},
  "pmw7iehb6gty": {"name": "制式箭矢","kind": "payload","channel": "arrow","socket": ["aim","sensor","scope","core"]},
  "pmw7iduhgj9q": {"name": "训练箭矢","kind": "payload","channel": "arrow"},
  "pv2-02": {"name": "气压风箱","kind": "launcher","launch": ["pellet","net"],"mount": "air","socket": ["control"]},
  "pv2-03": {"name": "磁轨加速器","kind": "launcher","launch": ["pellet"],"body": ["arc","beam","prism"],"bridge": true,"mount": "rail","socket": ["control"]},
  "pv2-08": {"name": "燃油罐","kind": "payload","channel": "oil","body": ["oil"],"socket": ["powder","scope"]},
  "pv2-10": {"name": "捕网","kind": "payload","channel": "net","body": ["net"],"socket": ["aim","sensor","scope"]},
  "pv2-15": {"name": "谐振腔","kind": "modifier","body": ["arc","beam","prism"],"socket": ["sensor","scope"]},
  "pv2-16": {"name": "聚焦环","kind": "modifier","body": ["arc","beam","prism"],"socket": ["sensor","scope"]},
  "pv2-17": {"name": "离子束","kind": "modifier","shape": "burst","body": ["arc","beam","prism"],"socket": ["sensor","scope"]},
  "pv2-21": {"name": "回响","kind": "modifier","body": ["arrow","heavy","pellet","arc","beam","prism"],"relay": true,"socket": ["aim","sensor","scope"]},
  "pv2-23": {"name": "哨戒","kind": "attachment","attach": "sentry","attachClass": "件"},
  "pmwdbsbs05ty": {"name": "维度坍缩奇点","kind": "field","channel": "singularity","socket": ["sensor","scope"]},
  "pv3-03": {"name": "碎石弹","kind": "payload","channel": "heavy"},
  "pv4-02": {"name": "钟摆臂","kind": "launcher","launch": ["heavy","oil"],"mount": "thrower","socket": ["control"]},
  "pv5-03": {"name": "棱镜座","kind": "field","channel": "prism","socket": ["sensor","scope"]},
  "pv7-01": {"name": "残血处决者","kind": "attachment","attach": "sensor"},
  "pv7-02": {"name": "重瞄锤","kind": "attachment","attach": "sensor"},
  "pv7-04": {"name": "看守者-低智能","kind": "attachment","attach": "control"},
  "pv11ore01": {"name": "钻头","kind": "mining"},
  "pv11ore02": {"name": "矿斗","kind": "mining"},
  "pv11ore03": {"name": "分选盘","kind": "mining"},
  "pv11ore04": {"name": "矿灯","kind": "mining"},
})

const ROOT_KEYS = { p: 'platform', w: 'power', c: 'carrier' }
const ROOT_LABELS = { p: '平台', w: '动力', c: '载体' }
const DEFAULT_TOWER_LEVEL = 4
const ROOT_PATHS = ['p', 'w', 'c']
const TECH_ROLES = Object.freeze({innovation:'创新型', extension:'拓展型', terminal:'终结型'})
// v500 沿用审计结果。后续新配件直接声明 techRole，不往这里追加 ID。
const LEGACY_TECH_ROLES = Object.freeze({
  "pmw7l65tfk5l": "innovation",
  "pmw7kum00g64": "innovation",
  "pmw7ktxz4yzd": "terminal",
  "pmw7k4t6twrw": "innovation",
  "pmw7k46wzdb8": "innovation",
  "pmw7k27qifkm": "extension",
  "pmw7jz0zi6ts": "innovation",
  "pmw7jyup2oap": "extension",
  "pmw7jx3d7wfs": "innovation",
  "pmw7jsjy2x82": "extension",
  "pmw7ju8g55qu": "terminal",
  "pmw7jqpl79g8": "extension",
  "pmw7jopnij6t": "innovation",
  "pmw7jl8ajkas": "innovation",
  "pmw7jjv4rntq": "terminal",
  "pmw7ipn70df1": "extension",
  "pmw7ioe2gh0g": "extension",
  "pmw7ilwblm7u": "terminal",
  "pmw7ilkbqbgp": "extension",
  "pmw7ihu4y1hz": "innovation",
  "pmw7ihbbxve2": "extension",
  "pmw7iglaf0iv": "innovation",
  "pmw7ifu1x8zc": "extension",
  "pmw7ifa76li8": "innovation",
  "pmw7iehb6gty": "extension",
  "pmw7iduhgj9q": "innovation",
  "pv2-02": "innovation",
  "pv2-03": "terminal",
  "pv2-08": "innovation",
  "pv2-10": "terminal",
  "pv2-15": "extension",
  "pv2-16": "terminal",
  "pv2-17": "terminal",
  "pv2-21": "terminal",
  "pv2-23": "terminal",
  "pmwdbsbs05ty": "terminal",
  "pv3-03": "extension",
  "pv4-02": "extension",
  "pv5-03": "innovation",
  "pv7-01": "terminal",
  "pv7-02": "terminal",
  "pv7-04": "terminal",
  "pv11ore01": "extension",
  "pv11ore02": "extension",
  "pv11ore03": "terminal",
  "pv11ore04": "terminal",
})
function techRoleOf(part) {
  const value = part.techRole ?? set(LEGACY_TECH_ROLES, part.id)
  return typeof value === 'string' && Object.hasOwn(TECH_ROLES, value) ? value : undefined
}
function techRoleError(part, required = true) {
  if (Object.hasOwn(part, 'techRole') && (typeof part.techRole !== 'string' || !Object.hasOwn(TECH_ROLES, part.techRole))) {
    return '科技树定位只能选一种：创新型、拓展型或终结型'
  }
  return required && !techRoleOf(part) ? '请选择科技树定位' : ''
}
const TRAINING_ROOTS = Object.freeze({platform:'pmw7iglaf0iv', power:'pmw7ifa76li8', carrier:'pmw7iduhgj9q'})
const ORE_START_ROOTS = Object.freeze({platform:'pmw7ihbbxve2', power:'pmw7ifu1x8zc', carrier:'pmw7iehb6gty'})
const starterRoots = tower => tower === 'ore' ? ORE_START_ROOTS : TRAINING_ROOTS
const baseStar = part => {
  const stars = list(part.stars).filter(n => Number.isSafeInteger(n) && n > 0)
  return stars.length ? Math.min(...stars) : part.star || 1
}
const requiredPartLevel = (part, path, tower) => (
  tower === 'ore' && isRoot(path) && ORE_START_ROOTS[ROOT_KEYS[path]] === part.id ? 1
  : Math.max(depthOfPath(path), baseStar(part))
)
const CHANNEL_LABELS = { arrow: '箭矢', heavy: '重弹', pellet: '金属小弹', oil: '燃油罐', net: '捕网', arc: '电流', beam: '激光', prism: '棱镜场', singularity: '奇点', inherit: '随动力' }
const SOCKET_LABELS = { aim: '弹道追踪', sensor: '选敌', scope: '抑制', string: '弦力', control: '动力控制', sentry: '哨戒', powder: '火药', fragment: '破片', core: '晶核' }
const KIND_LABELS = { support: '结构', launcher: '动力', payload: '实体弹体', field: '场', modifier: '修饰', adapter: '中继', attachment: '附槽件', mining: '采矿' }
const MOUNT_LABELS = { bow: '弓弦', thrower: '抛臂', air: '气压', rail: '磁轨', optic: '光学' }

const EFFECT_NOTES = Object.freeze({
  'pmw7jsjy2x82': '挂入晶核槽，为宿主的命中附加短暂减速，装填时间增加。',
  'pv2-08': '落地留油（1.5 格，3 秒），未点燃不扣血、不炸。火药在碰撞时引火；附近的爆炸或等离子明火也能点燃这摊油。',
  'pmw7kum00g64': '电流命中后向附近目标跳跃；穿透增加传播路程，分裂在命中处派出更细的电弧。',
  'pmw7jl8ajkas': '每次命中把部分伤害分给裂弹。有穿透时主弹可在下一次命中再分；各开口按裂束编号循环对应，各自生效。附槽控制所有裂束。',
  'pv2-10': '飞行中张开；碰到目标后罩住附近的敌人。减速范围、强度和持续时间见战斗参数。',
  'pmw7ilkbqbgp': '贴在装药弹头时击中爆炸；贴在燃油罐时，罐破裂才会引火。',
  'pmw7ilwblm7u': '钢珠作附槽时装入装药弹头，需火药才会飞散。',
})

const list = (value) => Array.isArray(value) ? value : []
const has = (value, item) => list(value).includes(item)
const overlaps = (left, right) => list(left).some(v => has(right, v))
const set = (obj, key) => Object.hasOwn(obj ?? {}, key) ? obj[key] : undefined
const count = (v) => Number.isFinite(v) && v > 0 ? Math.floor(v) : 0

const indexOf = (text) => /^(?:0|[1-9][0-9]*)$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : -1
const isRoot = (path) => ROOT_PATHS.includes(path)
const role = (path) => isRoot(path) ? 'base' : 'body'
const towerFits = (p, tower) => !tower || !['bolt', 'ore'].includes(p.tower) || p.tower === tower
const partBehaviorKey = (part) => set(BUILTIN, part.id)?.name ?? part.name
const partProfile = (part) => {
  if (!part) return {}
  const { name: _name, ...defaults } = set(BUILTIN, part.id) ?? {}
  return { ...defaults, ...(!part.fit6 || profileError(part.fit6) ? {} : part.fit6) }
}
function profileError(fit) {
  if (!fit || typeof fit !== 'object' || Array.isArray(fit)) return '通道规则应当是对象'
  for (const [key, value] of Object.entries(fit)) {
    if (key === 'kind' && set(KIND_LABELS, value)) continue
    if (key === 'shape' && ['multishot','burst','split'].includes(value)) continue
    if (key === 'channel' && set(CHANNEL_LABELS, value)) continue
    if (key === 'attach' && set(SOCKET_LABELS, value)) continue
    if (key === 'attachClass' && typeof value === 'string' && ['心','架','力','件','场'].includes(value)) continue
    if (key === 'mount' && set(MOUNT_LABELS, value)) continue
    if (['relay','fork','bridge','axisPower'].includes(key) && typeof value === 'boolean') continue
    const pool = key === 'socket' ? SOCKET_LABELS : ['launch','body'].includes(key) ? CHANNEL_LABELS : null
    if (pool && Array.isArray(value) && value.every(x => typeof x === 'string' && x !== 'inherit' && Object.hasOwn(pool, x))) continue
    return `未知或写错的规则：${key}`
  }
  return ''
}

const depthOfPath = (path) => path.split('#')[0].split('/').length
const parentOfPath = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null
const validHostPath = (path) => /^[pwc](?:\/(?:0|[1-9][0-9]*))*$/.test(path)
const idAtPath = (asm, path) => isRoot(path) ? asm.roots[ROOT_KEYS[path]] : set(asm.tree, path)
const heart = { name: '塔心', self: ['心'], need: [] }
function interfaceError(child, host) {
  const need = list(child.need)
  return need.length && !overlaps(need, host.self) ? `${child.name}要接在「${need.join('、')}」后面，${host.name}给的是「${list(host.self).join('、') || '没填'}」` : ''
}

function rootChannel(asm, byId) {
  const power = partProfile(byId.get(asm.roots.power))
  const carrier = partProfile(byId.get(asm.roots.carrier))
  return carrier.channel === 'inherit' ? power.launch?.[0] : carrier.channel
}

/** 缺根可以继续编辑；同时装好时才核对动力→载体。资源塔只读取采集支路。 */
function rootPairError(asm, byId, tower) {
  if (tower === 'ore') return ''
  const power = byId.get(asm.roots.power), carrier = byId.get(asm.roots.carrier)
  if (!power || !carrier) return ''
  const from = partProfile(power), to = partProfile(carrier)
  // 未声明弹体的旧自定义件要在工作台补通道；没有编码过的两件旧测试/结构根仍可共存。
  if (!from.kind && !to.kind) return ''
  const out = rootChannel(asm, byId)
  if (!from.launch?.length || !out || !from.launch.includes(out) || (to.channel === 'inherit' && (from.mount === 'optic' || from.axisPower))) {
    return `${power.name}不能驱动${carrier.name}；它能发${list(from.launch).map(k => CHANNEL_LABELS[k]).join('、') || '（未配置通道）'}`
  }
  return ''
}

function partsAtHost(host, path) {
  const pos = role(path), out = []
  const ports = count(host.portsBy?.[pos])
  if (isRoot(path)) out.push('root')
  if (ports > 0) out.push('mid')
  if (!ports || count(host.attachBy?.[pos]) > 0) out.push('tip')
  return out
}

function hostAt(asm, byId, path) {
  if (!validHostPath(path)) return undefined
  const host = byId.get(idAtPath(asm, path))
  if (!host) return undefined
  const parent = parentOfPath(path)
  if (!parent) return host
  const upstream = hostAt(asm, byId, parent)
  return upstream && indexOf(path.slice(parent.length + 1)) >= 0 &&
    indexOf(path.slice(parent.length + 1)) < count(upstream.portsBy?.[role(parent)]) ? host : undefined
}

function canAttachClass(part, host) {
  const declared = partProfile(part).attachClass
  const type = declared ? [declared] : list(part.self).length ? part.self : part.need
  return !list(host.attachClasses).length || overlaps(host.attachClasses, type)
}

function attachError(part, host, hostPath, channel) {
  const fail = (s) => `${host.name}的附槽${s}`
  if (!has(part.pos, 'attach')) return `${part.name}不是附槽件`
  const segment = list(part.slotParts)
  if (!segment.includes('any') && !overlaps(segment, partsAtHost(host, hostPath))) return fail(`不能贴${part.name}（部位不对）`)
  if (list(host.slotTags).length && !overlaps(host.slotTags, part.tags)) return fail(`不收${part.name}（标签不对）`)
  if (!canAttachClass(part, host)) return fail(`不收${part.name}（接口类不对）`)
  const h = partProfile(host), a = partProfile(part)
  if ((h.kind || h.socket) && (!a.attach || !has(h.socket, a.attach))) return fail(`不收${part.name}（需要${SOCKET_LABELS[a.attach] || '已声明用途'}槽）`)
  if (a.attach === 'aim' && (hostPath[0] !== 'c' || ['arc','beam','prism','singularity'].includes(channel))) {
    return fail('需要可转向的飞行弹体，光、电流和动力件只接受出手前选敌')
  }
  return ''
}

/** 在同一位置试装：只验候选和被它改变的通道；不替玩家删除旧件。 */
function placementError(asm, byId, path, part, options = {}) {
  const { tower, level, maxDepth = Infinity } = options
  const [hostPath, rawIndex, extra] = path.split('#')
  const attached = rawIndex !== undefined
  if (extra !== undefined || !validHostPath(hostPath)) return '这个槽位地址无效'
  if (!part) return '' // 允许移走无效旧件；调用方区分「删除」与「未知 ID」。
  if (!towerFits(part, tower)) return `「${part.name}」不属于当前塔型`
  const depth = depthOfPath(hostPath)
  if (depth > maxDepth || (level != null && depth > level)) return `第 ${depth} 层还没有开放`
  const star = requiredPartLevel(part,path,tower)
  if (level != null && star > level) return `Lv${level} 的塔装不了 ${star}★ 配件`
  const profile = partProfile(part)
  const channel = rootChannel(asm, byId)
  if (attached) {
    const host = hostAt(asm, byId, hostPath), i = indexOf(rawIndex)
    if (!host) return '附槽宿主不存在'
    if (i < 0 || i >= count(host.attachBy?.[role(hostPath)])) return `${host.name}没有这个附槽`
    return attachError(part, host, hostPath, hostPath[0] === 'c' ? channel : undefined)
  }
  if (isRoot(path)) {
    const key = ROOT_KEYS[path]
    if (!has(part.pos, 'base') || (!has(part.axes, key) && !(key === 'power' && profile.axisPower))) return `${ROOT_LABELS[path]}根不收${part.name}`
    const why = interfaceError(part, heart)
    if (why) return why
    if (path !== 'p' && !options.skipPair) return rootPairError({ ...asm, roots: { ...asm.roots, [key]: part.id } }, byId, tower)
    return ''
  }
  const parentPath = parentOfPath(path)
  const parent = hostAt(asm, byId, parentPath)
  if (!parent) return '开口宿主不存在'
  const i = indexOf(path.slice(parentPath.length + 1))
  if (i < 0 || i >= count(parent.portsBy?.[role(parentPath)])) return `${parent.name}没有这个开口`
  if (!has(part.pos, 'body')) return `${part.name}装不进这个口`
  if (path[0] === 'p' && !has(part.axes, 'platform')) return `${parent.name}是平台；这个口只接平台结构件`
  if (path[0] === 'w' && !has(part.axes, 'power')) return `${parent.name}在动力支路；载体要装到载体支路`
  if (path[0] === 'c' && !has(part.axes, 'carrier') && !profile.bridge) return `${part.name}不是载体支路的件`
  if (profile.kind === 'mining' && (tower === 'bolt' || path[0] !== 'c')) return `${part.name}只装在资源塔的采集支路`
  if (tower === 'ore' && path[0] === 'c' && profile.kind !== 'mining') return '资源塔的载体开口只接采集配件'
  const parentProfile = partProfile(parent)
  if (path[0] === 'c' && (profile.kind === 'payload' || profile.kind === 'field')) {
    for (let upstream = parentPath; upstream; upstream = parentOfPath(upstream)) {
      const producer = byId.get(idAtPath(asm, upstream))
      if (producer && partProfile(producer).shape) return `${producer.name}的下游只改动已经成形的攻击，不能更换载体`
    }
  }
  const fieldChannel = path[0] === 'c' && ['arc','beam','prism'].includes(channel)
  const flowInterfaces = [...list(parent.self)]
  if (fieldChannel && parentProfile.relay && !flowInterfaces.includes('场')) flowInterfaces.push('场')
  if (fieldChannel && profile.relay && flowInterfaces.includes('场') && !flowInterfaces.includes('件')) flowInterfaces.push('件')
  const samePayload = path[0] === 'c' && profile.kind === 'payload' && profile.channel === channel && parentProfile.channel === channel
  const why = samePayload ? '' : interfaceError(part, { ...parent, self: flowInterfaces })
  if (why) return why
  if (path[0] === 'c' && profile.body?.length && channel && !profile.body.includes(channel)) {
    return `${part.name}不能接入${CHANNEL_LABELS[channel] ?? channel}通道`
  }
  if (path[0] === 'w' && profile.mount && profile.mount !== parentProfile.mount && !profile.bridge) {
    return `${part.name}与${parent.name}的动力接口不同`
  }
  return ''
}

/** 不迁移、不丢件：旧模板可继续存/export，诊断保留具体槽位。 */
function assemblyIssues(asm, byId, opts = {}) {
  const out = []
  const check = (path, id, options = opts) => {
    if (id === '' || id == null) return
    if (typeof id !== 'string') { out.push({path, id:'', reason:'配件 ID 格式错误'}); return }
    const part = byId.get(id)
    const reason = part ? placementError(asm, byId, path, part, options) : `${path}的件已不在配件表里（${id}）`
    if (reason) out.push({path, id, reason})
  }
  for (const path of ROOT_PATHS) check(path, idAtPath(asm, path), {...opts, skipPair:true})
  const pair = rootPairError(asm, byId, opts.tower)
  if (pair) out.push({path:'c', id:asm.roots.carrier, reason:pair})
  for (const [path, id] of Object.entries(asm.tree ?? {})) {
    if (!validHostPath(path) || isRoot(path)) { out.push({path, id, reason:'开口地址无效'}); continue }
    check(path, id)
  }
  for (const [host, ids] of Object.entries(asm.slots ?? {})) {
    if (!Array.isArray(ids)) { out.push({path:host, id:'', reason:'附槽记录不完整'}); continue }
    ids.forEach((id, i) => check(`${host}#${i}`, id))
  }
  return out
}

function clearBelow(asm, path) {
  for (const key of Object.keys(asm.tree)) if (key.startsWith(`${path}/`)) delete asm.tree[key]
  for (const key of Object.keys(asm.slots)) if (key === path || key.startsWith(`${path}/`)) delete asm.slots[key]
}

function changedAssemblyIssue(before, after, map, options = {}) {
  const issueKey = ({path,id,reason}) => JSON.stringify([path,id,reason])
  const old = new Set(assemblyIssues(before, map, options).map(issueKey))
  return assemblyIssues(after, map, options).find(i => !old.has(issueKey(i)))
}

function placeInAssembly(asm, map, path, partId, options = {}) {
  const fail = reason => ({asm,errors:[reason]})
  const [host, rawIdx, extra] = path.split('#')
  const i = rawIdx === undefined ? -1 : indexOf(rawIdx)
  if (!validHostPath(host) || extra !== undefined || (rawIdx !== undefined && i < 0)) return fail('这个槽位地址无效')
  const part = partId ? map.get(partId) : null
  if (partId && !part) return fail('没有这件配件')
  const why = placementError(asm,map,path,part,options)
  if (why) return fail(why)
  if (part && !isRoot(path)) {
    let upstream = i >= 0 ? host : parentOfPath(path)
    while (upstream) {
      const hostPart = map.get(idAtPath(asm,upstream))
      const blocked = hostPart && placementError(asm,map,upstream,hostPart,options)
      if (blocked) return fail(`先处理 ${upstream}：${blocked}`)
      upstream = parentOfPath(upstream)
    }
  }
  const current = (i < 0 ? idAtPath(asm,path) : asm.slots?.[host]?.[i]) || null
  if (current === partId) return {asm,errors:[]}
  const next = {...asm,roots:{...asm.roots},tree:{...asm.tree},slots:{...asm.slots},baseId:null}
  if (i >= 0) {
    const arr = Array.isArray(next.slots[host]) ? [...next.slots[host]] : []
    while (arr.length <= i) arr.push('')
    arr[i] = partId ?? ''
    next.slots[host] = arr
  } else {
    if (isRoot(path)) next.roots[ROOT_KEYS[path]] = partId
    else if (partId) next.tree[path] = partId
    else delete next.tree[path]
    clearBelow(next,path)
  }
  // 换动力后，序流载体会改走另一个通道；留在这条支路上的旧件也要验。
  const issue = !options.skipPair && path === 'w' && part && partProfile(map.get(next.roots.carrier)).channel === 'inherit'
    ? changedAssemblyIssue(asm,next,map,options) : undefined
  return issue ? fail(`${issue.path}：${issue.reason}`) : {asm:next,errors:[]}
}

/** 手动换件：新件优先，旧件只在无法接入时拆下。模板仍走严格校验。 */
function previewPlacement(asm, map, path, partId, options = {}) {
  const fail = reason => ({asm, errors:[reason], removed:[]})
  const result = placeInAssembly(asm, map, path, partId, {...options, skipPair:true})
  if (result.errors.length) return fail(result.errors[0])
  if (result.asm === asm) return {...result, removed:[]}
  const next = result.asm
  const belongs = (p, root) => p === root || p.startsWith(`${root}/`) || p.startsWith(`${root}#`)
  const erase = p => {
    const [host, idx] = p.split('#')
    if (idx !== undefined) {
      if (Array.isArray(next.slots[host])) {
        const ids = [...next.slots[host]]
        ids[Number(idx)] = ''
        next.slots[host] = ids
      }
    } else {
      if (isRoot(p)) next.roots[ROOT_KEYS[p]] = null
      else delete next.tree[p]
      clearBelow(next,p)
    }
  }
  const occupied = a => [
    ...ROOT_PATHS.map(p => [p,idAtPath(a,p)]),
    ...Object.entries(a.tree),
    ...Object.entries(a.slots).flatMap(([p,ids]) => list(ids).map((id,i) => [`${p}#${i}`,id])),
  ].filter(([,id]) => typeof id === 'string' && id)
  const removedReasons = new Map()
  if (partId && !path.includes('#')) {
    // 先还原下游；确实无法留在新宿主/通道上的节点才移除。
    for (const [p,id] of Object.entries(asm.tree)) if (p.startsWith(`${path}/`)) next.tree[p] = id
    for (const [p,ids] of Object.entries(asm.slots)) if (p === path || p.startsWith(`${path}/`)) next.slots[p] = ids
  }
  if (partId && (path === 'w' || path === 'c')) {
    const conflict = rootPairError(next,map,options.tower)
    if (conflict) {
      const other = path === 'w' ? 'c' : 'w'
      removedReasons.set(other, conflict)
      erase(other)
    }
  }
  const old = new Set(assemblyIssues(asm,map,options).map(i => JSON.stringify(i)))
  const issues = assemblyIssues(next,map,options).sort((a,b) => a.path.length-b.path.length)
  for (const issue of issues) {
    if (!belongs(issue.path,path) && old.has(JSON.stringify(issue))) continue
    if (belongs(path,issue.path)) return fail(issue.reason)
    removedReasons.set(issue.path, issue.reason)
    erase(issue.path)
  }
  const remaining = new Map(occupied(next))
  const removed = occupied(asm).filter(([p,id]) => p !== path && remaining.get(p) !== id)
    .map(([p,id]) => ({path:p,id,reason:[...removedReasons].find(([root]) => belongs(p,root))?.[1] ?? '宿主已卸下'}))
  return {asm:next,errors:[],removed}
}

/** 业务只消费可达、合法的件；坏支路留在存档，直到玩家主动修。 */
function activeAssembly(asm, byId, options = {}) {
  const issues = assemblyIssues(asm, byId, options)
  const invalid = new Set(issues.map(e => e.path))
  const roots = { ...asm.roots }, tree = {}, slots = {}
  for (const path of ROOT_PATHS) if (invalid.has(path)) roots[ROOT_KEYS[path]] = null
  const live = (path) => {
    for (let p = path; p; p = parentOfPath(p)) if (invalid.has(p)) return false
    return true
  }
  const order = (a,b) => depthOfPath(a) - depthOfPath(b) || a.localeCompare(b, 'en', {numeric:true})
  for (const path of Object.keys(asm.tree ?? {}).sort(order)) if (live(path) && asm.tree[path]) tree[path] = asm.tree[path]
  for (const path of Object.keys(asm.slots ?? {}).sort(order)) {
    const ids = asm.slots[path]
    if (live(path) && Array.isArray(ids)) slots[path] = ids.map((id,i) => invalid.has(`${path}#${i}`) ? '' : id)
  }
  return { ...asm, roots, tree, slots }
}

/**
 * T11.10.1 · 弹射塔九段与归属
 * 口径文件：塔防设定/60-弹射塔标准体系.md
 *
 * 每段只有一个主人：
 *   基座 platform —— 看得见谁（目标）、转不转得到（瞄准）
 *   动力 power    —— 什么时候扣扳机（开火）、多久推一次（装填）、推多狠（发射）
 *   载体 carrier  —— 推出去之后的一切（飞行 / 命中 / 生效 / 残留）
 * 配件写某一段却不带该段主人的轴 → 「轴段不符」，构造台会标红，游戏里只提示不阻断。
 */
const STAGE_OWNER = {
  目标: 'platform',
  瞄准: 'platform',
  开火: 'power',
  装填: 'power',
  发射: 'power',
  飞行: 'carrier',
  命中: 'carrier',
  生效: 'carrier',
  残留: 'carrier',
}
const STAGE_LABEL = {
  目标: '索敌', 瞄准: '瞄准', 开火: '开火条件', 装填: '装填',
  发射: '发射', 飞行: '飞行', 命中: '命中', 生效: '生效', 残留: '残留',
}
const STAGE_ORDER = ['目标', '瞄准', '开火', '装填', '发射', '飞行', '命中', '生效', '残留']

function partAxes(part) {
  if (Array.isArray(part?.axes) && part.axes.length) return part.axes.slice()
  return part?.axis ? [part.axis] : []
}

/**
 * 这些是构造台的默认占位，不算"写了这一段"：
 *   命中「单体命中」、飞行「沿用上游形态」、装填「按发力件本身的节奏」、
 *   生效「结构：N 个口 / M 个附槽」——后者是拓扑描述，不是效果。
 */
const STAGE_PLACEHOLDER = [
  /^$/, /^无$/, /^—$/, /^-$/,
  /^单体命中$/, /^沿用上游形态$/, /^按发力件本身的节奏$/,
  /^结构\s*[:：]/, /^沿用/,
]
function stageSaidValue(value) {
  const text = typeof value === 'string' ? value : (value?.t ?? '')
  const said = String(text).trim()
  if (!said) return false
  return !STAGE_PLACEHOLDER.some((re) => re.test(said))
}

/** 这件配件写了哪些段，其中哪些段的主人轴它没有 */
function stageOwnershipIssues(part) {
  const axes = partAxes(part)
  const out = []
  const seen = new Set()
  for (const field of ['effects', 'effects2']) {
    const box = part?.[field]
    if (!box || typeof box !== 'object') continue
    for (const [stage, value] of Object.entries(box)) {
      if (!value || !stageSaidValue(value)) continue
      const owner = STAGE_OWNER[stage]
      if (!owner || axes.includes(owner) || seen.has(stage)) continue
      seen.add(stage)
      out.push({ stage, owner, field })
    }
  }
  return out
}

/**
 * 结构化机制 → 主人轴。比读效果文字可靠：机制是数据，文字是描述。
 * 动力：连发 burst / 同时多发 multishot / 蓄力 charge / 装填加速 haste
 * 载体：穿透 pierce / 溅射 splash / 连锁 chain / 减速 slow / 标记 mark / 击退 knock / 分裂 split
 * 基座：索敌 targeting / 开火条件 fireWhen / 采集 mine（矿塔的"看得见敲什么"，待定见 57 号）
 */
const MECH_AXIS = {
  burst: 'power', multishot: 'power', charge: 'power', haste: 'power',
  pierce: 'carrier', splash: 'carrier', chain: 'carrier', slow: 'carrier',
  mark: 'carrier', knock: 'carrier', split: 'carrier',
  targeting: 'platform', fireWhen: 'platform',
  // mine（采集）暂不纳入：矿塔没有装填/飞行段，归属待 57 号拍板
  mine: null,
}

/** 机制与轴不符：这件带着某机制，却没有该机制的主人轴 */
function mechanismOwnershipIssues(axes, mechanisms) {
  const list = Array.isArray(axes) ? axes : []
  const out = []
  for (const key of mechanisms || []) {
    const owner = MECH_AXIS[key]
    if (!owner || list.includes(owner)) continue
    out.push({ mech: key, owner })
  }
  return out
}

/** 一键补轴：按它实际写的段，把缺的主人轴补上（顺序 平台/动力/载体） */
function axesWithOwners(part) {
  const axes = new Set(partAxes(part))
  for (const issue of stageOwnershipIssues(part)) axes.add(issue.owner)
  return ROOT_PATHS.map(path => ROOT_KEYS[path]).filter(key => axes.has(key))
}

globalThis[Symbol.for('cunxu.partRules6')] = Object.freeze({
  ROOT_KEYS, ROOT_LABELS, ROOT_PATHS, STAGE_OWNER, stageSaidValue, MECH_AXIS, mechanismOwnershipIssues, STAGE_LABEL, STAGE_ORDER, stageOwnershipIssues, axesWithOwners, DEFAULT_TOWER_LEVEL, TECH_ROLES, techRoleOf, techRoleError, TRAINING_ROOTS, ORE_START_ROOTS, starterRoots, requiredPartLevel, CHANNEL_LABELS, SOCKET_LABELS, KIND_LABELS, MOUNT_LABELS, EFFECT_NOTES, partBehaviorKey, partProfile, profileError, depthOfPath, parentOfPath, validHostPath, idAtPath, heart, interfaceError, rootChannel, rootPairError, partsAtHost, canAttachClass, placementError, assemblyIssues, clearBelow, changedAssemblyIssue, placeInAssembly, previewPlacement, activeAssembly
})
})()
