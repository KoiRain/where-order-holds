import { useEffect, useRef } from 'react'
import type { StartScreenProps } from '../contracts'
import { OrderKey } from './OrderKey'
import './order-field.css'

export function StartScreen({ version, blocked, canContinue, onContinue, onLevelSelect, onSettings, onAbout }: StartScreenProps) {
  const station = useRef<HTMLElement>(null)
  const atlasKey = canContinue ? 2 : 1
  useEffect(() => {
    if (!station.current) return
    station.current.inert = blocked
    if (blocked) return
    function jump(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !/^[1-4]$/.test(e.key)) return
      if (document.querySelector('[role="dialog"], dialog[open], .g-cmd, [data-transition]')) return
      const control = station.current?.querySelector<HTMLButtonElement>(`button[data-key="${e.key}"]`)
      if (control) { e.preventDefault(); control.click() }
    }
    window.addEventListener('keydown', jump)
    return () => window.removeEventListener('keydown', jump)
  }, [blocked])
  return <main className="order-home oc-shell" ref={station} aria-label="主菜单">
    <header className="order-mast"><span><i aria-hidden="true"/>守潮观测台</span><small>{version}</small></header>
    <section className="order-menu">
      <small lang="en">WHERE ORDER HOLDS</small><h1>存序无终</h1>
      <nav aria-label="主菜单操作">
        {canContinue && <OrderKey label="继续游戏" shortcut={1} variant="resume" onClick={onContinue}/>}
        <OrderKey label="选择关卡" shortcut={atlasKey} variant="atlas" onClick={onLevelSelect}/>
        <div className="order-secondary"><OrderKey label="设置" shortcut={atlasKey+1} variant="settings" onClick={onSettings}/><OrderKey label="关于" shortcut={atlasKey+2} variant="about" onClick={onAbout}/></div>
      </nav>
    </section>
    <footer className="order-register" aria-hidden="true"><i/>序列同步<span/><b>φ</b></footer>
  </main>
}
