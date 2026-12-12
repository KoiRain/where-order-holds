import { play } from '../../audio/sfx'
import { CommandBar, type CommandResult } from '../game/CommandBar'
import type { Suggest } from '../game/commands'

interface Props {
  open: boolean
  onClose(): void
  onToggleDev?(): void
}

const toggleDev: Suggest = { cmd: '/1', fill: '1', hint: '切换关卡编辑工具' }

function suggestShell(input: string): Suggest[] {
  const bare = input.trim().replace(/^\/+/, '')
  return !bare || bare === '1' ? [toggleDev] : []
}

export function ShellCommandBar({ open, onClose, onToggleDev }: Props) {
  if (!open) return null

  function run(command: string): CommandResult {
    if (command.replace(/^\/+/, '') !== '1') return { text: '未知命令', error: true }
    if (!onToggleDev) return { text: '当前身份无权切换关卡编辑工具', error: true }
    onToggleDev()
    play('confirm')
    onClose()
    return { text: '' }
  }

  return (
    <div className="oc-shell oc-command"><CommandBar
      open
      intro="输入 /1 切换关卡编辑工具，Enter 执行，Tab 补全，Esc 关闭。"
      suggestions={suggestShell}
      onClose={onClose}
      onCommand={run}
    /></div>
  )
}
