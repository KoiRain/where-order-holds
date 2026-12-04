import { PARTS6 } from '../../data/parts6'
import { attributeOptions } from './commandAttributes'
import { RESOURCE_TARGETS } from './commandResources'

export const COMMANDS = [
  { name: 'help', desc: '查看用法' },
  { name: 'game', desc: '对局、编辑模式和时间' },
  { name: 'world', desc: '序锚、熵体、波次和地图' },
  { name: 'resource', desc: '本局余额和配件库存' },
  { name: 'attr', desc: '属性覆盖' },
] as const

type Choices = readonly string[] | ((args: readonly string[], enemies: readonly string[]) => readonly string[])
type Arg = { label: string; choices?: Choices }
const arg = (label: string, choices?: Choices): Arg => ({ label, choices })
const route = <T extends string>(id: T, path: string, desc: string, ...args: Arg[]) => ({ id, path, desc, args })
const toggle = arg('[on|off]', ['on', 'off'])
const enemy = arg('<类型>', (_, ids) => ids)
const count = arg('[数量]')
const kind = arg('<类别>', attributeOptions)
const target = arg('<字段|对象>', attributeOptions)
const field = arg('[字段]', attributeOptions)
const stock = () => ['all', ...PARTS6.parts.map(p => p.id)]
const routes = [
  route('help', 'help', '查看分组用法', arg('[分组]', COMMANDS.slice(1).map(c => c.name))),
  route('editor', 'game editor', '进出调试编辑模式'),
  route('restart', 'game restart', '重开本局'),
  route('save', 'game save', '写入地图、刷怪和属性覆盖'),
  route('clearLog', 'game log clear', '清空命令日志'),
  route('stat', 'game status', '查看本局状态'),
  route('god', 'game mode god', '锁定资源、塔和序锚血量', toggle),
  route('pause', 'game time pause', '暂停或继续'),
  route('stop', 'game time freeze', '冻结世界，仍可建造和升级', toggle),
  route('time', 'game time jump', '跳到对局时间', arg('<秒>')),
  route('tide', 'game time tide', '查看潮汐或跳到相位起点', arg('[相位]', ['潮前', '涨潮', '满潮', '退潮'])),
  route('speed', 'game time speed', '调整倍速（0.1–10）', arg('<倍率>', ['0.1', '0.5', '1', '2', '3', '5', '10'])),
  route('result', 'game result', '直接结算', arg('<win|lose>', ['win', 'lose'])),
  route('anchorStatus', 'world anchor status', '查看序锚血量'),
  route('hp', 'world anchor hp', '设当前血量，-1 无限，0 判负', arg('<数值>')),
  route('maxhp', 'world anchor max', '设本局上限，-1 无限，0 判负', arg('<数值>')),
  route('damage', 'world anchor damage', '扣血，负数回血', arg('<数值>')),
  route('heal', 'world anchor heal', '回满血'),
  route('hit', 'world anchor hit', '模拟序锚受击', arg('<次数>')),
  route('breath', 'world anchor breath', '发动吐息，扫完即结算'),
  route('list', 'world enemy list', '查看熵体类型与数量'),
  route('spawn', 'world enemy spawn', '在鼠标格生成熵体（默认 1 只）', enemy, count),
  route('burst', 'world enemy burst', '在鼠标格涌出熵体（默认 12 只）', enemy, count),
  route('kill', 'world enemy clear', '清除全部、同类或坐标上的熵体', arg('<all|类型|x>', (_, ids) => ['all', ...ids]), arg('[y]')),
  route('freeze', 'world enemy freeze', '冻结场上熵体（默认 10 秒，0 解冻）', arg('[秒]')),
  route('scale', 'world enemy scale', '调整场上熵体的血量或速度', arg('<hp|speed>', ['hp', 'speed']), arg('<倍率>')),
  route('wave', 'world wave jump', '跳到指定波次', arg('<波次>')),
  route('skip', 'world wave next', '开始下一波'),
  route('dirt', 'world map dirt', '查看脏格数或设置全图污浊', arg('[0–1]')),
  route('where', 'world map cell', '查看鼠标格或指定坐标', arg('[x]'), arg('[y]')),
  route('junction', 'world map junctions', '查看岔口'),
  route('path', 'world map paths', '显示或隐藏路径线'),
  route('towers', 'world tower list', '查看塔的座数、输出和结构'),
  route('get', 'resource get', '查余额', arg('[资源|all]', RESOURCE_TARGETS)),
  ...(['set', 'add', 'sub', 'mul'] as const).map(op => route(op, `resource ${op}`, {
    set: '设余额', add: '增加余额', sub: '扣减余额，最低为 0', mul: '按倍率调整余额',
  }[op], arg('<资源|all|资源=数值>', RESOURCE_TARGETS), arg('[数值|资源=数值]'), arg('[资源=数值]'))),
  route('stockGet', 'resource stock get', '查本局配件库存', arg('[ID|all]', stock)),
  route('stockSet', 'resource stock set', '设本局配件库存', arg('<ID|all>', stock), arg('<数量>')),
  route('attrGet', 'attr get', '查属性值和生效时机', kind, arg('[字段|对象]', attributeOptions), field),
  route('attrSet', 'attr set', '改一项属性覆盖', kind, target, arg('<字段|数值>', attributeOptions), arg('[数值]')),
  route('attrReset', 'attr reset', '清除一项属性覆盖', kind, target, field),
] as const

type Route = typeof routes[number]
export type CommandId = Route['id']
const paths = new Map<string, Route>(routes.map(spec => [spec.path, spec]))
const leaves = new Map<string, Route[]>()
for (const spec of routes) {
  const name = spec.path.slice(spec.path.lastIndexOf(' ') + 1)
  const matches = leaves.get(name)
  if (matches) matches.push(spec)
  else leaves.set(name, [spec])
}
const aliases = new Map(Object.entries({
  '0': 'help', '?': 'help', '1': 'game editor', map: 'game editor', 'test map': 'game editor', 'test map_editing': 'game editor',
  restart: 'game restart', r: 'game restart', again: 'game restart', 重开: 'game restart', save: 'game save', saveall: 'game save', 保存: 'game save',
  cls: 'game log clear', stat: 'game status', god: 'game mode god', pause: 'game time pause', stop: 'game time freeze',
  time: 'game time jump', tide: 'game time tide', speed: 'game time speed', hp: 'world anchor hp', maxhp: 'world anchor max',
  damage: 'world anchor damage', dmg: 'world anchor damage', heal: 'world anchor heal', hit: 'world anchor hit', breath: 'world anchor breath',
  list: 'world enemy list', spawn: 'world enemy spawn', burst: 'world enemy burst', kill: 'world enemy clear', freeze: 'world enemy freeze',
  weak: 'world enemy scale hp 0.5', buff: 'world enemy scale speed 1.5', wave: 'world wave jump', skip: 'world wave next',
  clean: 'world map dirt 0', dirt: 'world map dirt', where: 'world map cell', junction: 'world map junctions', path: 'world map paths',
  towers: 'world tower list', energy: 'resource set energy', 'test energy': 'resource set energy', stock: 'resource stock set all',
  win: 'game result win', lose: 'game result lose', 'test win': 'game result win', 'test lose': 'game result lose',
}))
const oldDefaults = new Map([['kill', 'all'], ['spawn', 'mote'], ['burst', 'mote'], ['wave', '1']])
const tokenize = (text: string) => text.trim().replace(/^\/+\s*/, '').split(/\s+/).filter(Boolean)
const usage = (spec: Route) => `/${spec.path}${spec.args.length ? ' ' + spec.args.map(a => a.label).join(' ') : ''}`
const descendants = (prefix: string) => routes.filter(r => !prefix || r.path.startsWith(prefix + ' '))

export function commandHelp(prefix = ''): string {
  if (!prefix) return [
    'Tab 逐级补全 · Enter 执行 · ↑↓ 选候选或翻历史',
    ...COMMANDS.map(c => `/${c.name}  ·  ${c.desc}`),
    '输入 /help <分组> 查看用法，例如 /help resource。',
  ].join('\n')
  const exact = paths.get(prefix)
  const lines = (exact ? [exact] : descendants(prefix)).map(spec => `${usage(spec)}  ·  ${spec.desc}`)
  if (prefix === 'resource') lines.push('可用资源 energy / ore / rare。例 /resource set energy=1.2M ore=50 rare=8')
  if (prefix === 'attr') lines.push('输入 /attr get global 查看全局字段。例 /attr set tower bolt damage 50')
  return lines.join('\n')
}

function matchRoute(tokens: readonly string[]) {
  for (let depth = 1; depth <= tokens.length; depth++) {
    const spec = paths.get(tokens.slice(0, depth).join(' ').toLowerCase())
    if (spec) return { spec, args: tokens.slice(depth) }
  }
  const matches = leaves.get(tokens[0]?.toLowerCase())
  if (matches?.length === 1) return { spec: matches[0], args: tokens.slice(1) }
  return undefined
}

export type ParsedCommand = { id: CommandId; args: string[]; usage: string; text?: never } | { text: string; error?: boolean; id?: never }
export function parseCommand(input: string): ParsedCommand {
  let tokens = tokenize(input)
  const head = tokens[0]?.toLowerCase() ?? ''
  const alias = aliases.get(head === 'test' ? `test ${tokens[1]?.toLowerCase() ?? ''}` : head)
  if (alias) {
    const rest = tokens.slice(head === 'test' ? 2 : 1)
    const fallback = oldDefaults.get(head)
    tokens = [...alias.split(' '), ...(rest.length || !fallback ? rest : [fallback])]
  }
  const match = matchRoute(tokens)
  if (!match) {
    const text = commandHelp(tokens.join(' ').toLowerCase())
    const matches = leaves.get(head)
    if (matches && matches.length > 1) return { text: `/${head} 重名，请用完整写法：\n${matches.map(usage).join('\n')}`, error: true }
    return text ? { text } : { text: `未知指令或分支 /${tokens.join(' ')} · 输入 /help`, error: true }
  }
  const { spec, args } = match
  if (spec.id === 'help') {
    const text = commandHelp(args.join(' ').toLowerCase())
    return text ? { text } : { text: '找不到这组指令 · 输入 /help', error: true }
  }
  const min = spec.args.filter(a => a.label.startsWith('<')).length
  if (args.length < min || args.length > spec.args.length) return { text: `用法 ${usage(spec)}`, error: true }
  if (['god', 'stop', 'result', 'scale'].includes(spec.id) && args[0] !== undefined) {
    args[0] = args[0].toLowerCase()
    const options = spec.args[0].choices as readonly string[]
    if (!options.includes(args[0])) return { text: `用法 ${usage(spec)}`, error: true }
  }
  return { id: spec.id, args, usage: usage(spec) }
}

export interface Suggest { cmd: string; hint: string; fill: string }
export function suggestCommands(input: string, enemies: readonly string[]): Suggest[] {
  const tokens = tokenize(input)
  const partial = /\s$/.test(input) ? '' : tokens.pop()?.toLowerCase() ?? ''
  const suggestion = (word: string, hint: string, more: boolean): Suggest => {
    const cmd = `/${[...tokens, word].join(' ')}`
    return { cmd, hint, fill: cmd + (more ? ' ' : '') }
  }
  const alias = aliases.get(tokens[0]?.toLowerCase())
  const match = alias ? matchRoute([...alias.split(' '), ...tokens.slice(1)]) : matchRoute(tokens)
  if (!match) {
    const prefix = tokens.join(' ').toLowerCase()
    const branches = [...new Set(descendants(prefix).map(spec => spec.path.split(' ')[tokens.length]))]
    if (!prefix && partial) for (const [name, matches] of leaves) if (matches.length === 1 && !branches.includes(name)) branches.push(name)
    return branches.filter(word => word.startsWith(partial)).map(word => {
      const target = [...tokens, word].join(' ').toLowerCase()
      const spec = paths.get(target) ?? (leaves.get(target)?.length === 1 ? leaves.get(target)?.[0] : undefined)
      return suggestion(word, spec?.desc ?? COMMANDS.find(c => c.name === word)?.desc ?? '', !spec || spec.args.length > 0)
    })
  }
  const { spec, args } = match
  const next = spec.args[args.length]
  if (!next) return []
  const choices = typeof next.choices === 'function' ? next.choices(args, enemies) : next.choices ?? []
  return choices.filter(word => word.toLowerCase().startsWith(partial)).map(word =>
    suggestion(word, next.label, args.length + 1 < spec.args.length),
  )
}
