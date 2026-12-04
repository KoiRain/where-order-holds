import type { Role } from './file-rules.mjs'
import { isTestLevel } from './file-rules.mjs'
import { isOfficialLevel } from './fileStorage'
import type { CommandId } from '../ui/game/commands'

export const canEditLevel = (role: Role, id: string) => role === 'developer' || (role === 'tester' && isTestLevel(id) && !isOfficialLevel(id))
export const canEditSave = (role: Role) => role === 'developer' || role === 'cheat'
const basic = new Set<CommandId>([
  'help', 'restart', 'clearLog', 'stat', 'anchorStatus', 'pause', 'list', 'where', 'towers',
  'junction', 'path', 'get', 'stockGet', 'attrGet',
])
export function canRunCommand(role: Role, id: CommandId, args: readonly string[], levelId: string) {
  if (id === 'editor' || id === 'save') return canEditLevel(role, levelId)
  if (role === 'developer' || role === 'cheat' || basic.has(id)) return true
  if (id === 'dirt' || id === 'tide') return args.length === 0
  return id === 'speed' && [1, 2, 3].includes(Number(args[0]))
}
