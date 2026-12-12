/** Native top-layer modality/inert background, with the game's own optical plate.
 * All external text is assigned via textContent. Confirm always defaults to cancel. */
function openPlate(message: string, confirmation: boolean): Promise<boolean> {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const plate = document.createElement('dialog')
  plate.className = 'optical-notice'
  plate.setAttribute('role', 'alertdialog')
  const title = document.createElement('h2')
  title.textContent = confirmation ? '确认操作' : '操作未完成'
  plate.setAttribute('aria-label', title.textContent)
  const body = document.createElement('p')
  body.textContent = message
  const keys = document.createElement('div')
  const safe = document.createElement('button')
  safe.type = 'button'
  safe.autofocus = true
  safe.textContent = confirmation ? '取消' : '知道了'
  keys.append(safe)
  plate.append(title, body, keys)
  return new Promise(resolve => {
    let accepted = false
    const finish = (yes: boolean) => { accepted = yes; plate.close() }
    if (confirmation) {
      const yes = document.createElement('button')
      yes.type = 'button'
      yes.textContent = '确认继续'
      yes.dataset.destructive = ''
      yes.addEventListener('click', () => finish(true))
      keys.append(yes)
    }
    safe.addEventListener('click', () => finish(false))
    // Stop menu shortcuts bubbling through the top layer; leave native Tab/Enter intact.
    plate.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); finish(false) }
    })
    plate.addEventListener('close', () => {
      plate.remove()
      if (previous?.isConnected && !document.querySelector('dialog:modal')) previous.focus({preventScroll:true})
      resolve(accepted)
    }, {once:true})
    document.body.append(plate)
    plate.showModal()
    safe.focus({preventScroll:true})
  })
}
export function confirmOptical(message: string) { return openPlate(message, true) }
export function notifyOptical(message: string) { void openPlate(message, false) }
