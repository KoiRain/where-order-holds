// 背景音乐（T7.1）：**音频外挂，代码仍然单文件**。
//
// 为什么这么分：
//   · 代码必须单文件 —— `dist/index.html` 那种多文件产物用的是 `<script type="module" src>`，
//     浏览器在 `file://` 下会按 CORS 拦掉跨文件模块，双击直接白屏。所以 JS/CSS 只能内联。
//   · 音频不用内联 —— `<audio>` 的媒体加载**不受这条限制**，`file://` 下相对路径照样能放。
//     所以 mp3 就放在 html 旁边（`dist/audio/` 或 `public/audio/`）。
//
// 代价只有一个：**单独把 html 拷走 = 没有音乐**（其余功能全在）。所以这里所有失败路径都是静默降级，
// 绝不因为少个文件就抛错、也不弹提示。
//
// 声音大小：音乐永远比音效低（默认 28%），否则点击音会被淹没。

import { BGM_FILES } from './audio-files'

export type BgmTrack = 'menu' | 'tide' | 'finale'

/**
 * 只含**真实存在**的曲目（构建时扫 `public/audio/` 生成）。
 * 缺的曲目不在这里，运行时也就不会去请求它 —— 否则控制台每次启动都刷 404。
 */
const SRC = BGM_FILES

let volume = 28
/** 音量追赶速度：0.05 ≈ 1.5 秒淡完，够慢，听不出"叠了两层" */
const RAMP = 0.05

let enabled = true
let armed = false
let current: BgmTrack | null = null
/** 已经开始响的那一轨（null = 还没有 / 播不了） */
let player: HTMLAudioElement | null = null

interface Ramp {
  el: HTMLAudioElement
  target: number
  done?: () => void
}
const ramps = new Set<Ramp>()
let raf = 0

function targetVolume(): number {
  return volume / 100
}

function cancelRamp(el: HTMLAudioElement): void {
  for (const r of ramps) {
    if (r.el === el) ramps.delete(r)
  }
  if (ramps.size === 0 && raf !== 0) {
    cancelAnimationFrame(raf)
    raf = 0
  }
}

function tick(): void {
  for (const r of ramps) {
    const v = r.el.volume
    const d = r.target - v
    if (Math.abs(d) < 0.008) {
      r.el.volume = r.target
      ramps.delete(r)
      r.done?.()
      continue
    }
    r.el.volume = Math.max(0, Math.min(1, v + d * RAMP))
  }
  raf = ramps.size > 0 ? requestAnimationFrame(tick) : 0
}

function ramp(el: HTMLAudioElement, target: number, done?: () => void): void {
  cancelRamp(el)
  ramps.add({ el, target, done })
  if (raf === 0) raf = requestAnimationFrame(tick)
}

function kill(el: HTMLAudioElement): void {
  ramp(el, 0, () => {
    el.pause()
    el.remove()
  })
}

function start(track: BgmTrack): void {
  const src = SRC[track]
  if (!src || typeof document === 'undefined') return
  const el = new Audio(src)
  el.loop = true
  el.preload = 'auto'
  el.volume = 0
  el.dataset.bgm = track
  el.style.display = 'none'
  document.body.appendChild(el)

  const old = player
  player = el
  // 缺文件 / 自动播放被拦：promise 会 reject。静默接住，别让游戏因为没音乐而报错。
  const p = el.play()
  if (p && typeof p.catch === 'function') p.catch(() => undefined)
  ramp(el, targetVolume())
  if (old && old !== el) kill(old)
}

/** 切曲：同一首不重来，避免每帧调用时反复打断 */
export function play(track: BgmTrack): void {
  if (current === track) return
  // 这一首没有文件：**保持现在这首**，别切到无声（菜单音乐跟着进对局，比突然静音好）
  if (!SRC[track]) return
  current = track
  if (!enabled) return
  if (!armed) return // 等第一次点击/按键（浏览器不许自动出声）
  start(track)
}

export function setVolume(v: number): void {
  const next = Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 28
  if (next === volume) return
  volume = next
  if (player) {
    cancelRamp(player)
    player.volume = targetVolume()
  }
  if (volume === 0) {
    for (const r of ramps) {
      if (r.el !== player) r.el.volume = 0
    }
  }
}

export function setEnabled(v: boolean): void {
  enabled = v
  if (!v) {
    if (player) {
      const el = player
      player = null
      ramp(el, 0, () => {
        el.pause()
        el.remove()
      })
    }
    return
  }
  if (current && armed && !player) start(current)
}

/**
 * 第一次交互时补播。
 *
 * 主菜单音乐在页面刚加载时就想起来，但那时还没有任何用户手势，浏览器的自动播放策略会拦。
 * 这里挂在第一次 pointerdown / keydown 上重试 —— 玩家只要点一下"开始"，音乐就接上了。
 */
export function armMusic(): void {
  if (armed || typeof window === 'undefined') return
  const kick = (): void => {
    armed = true
    if (enabled && current && !player) start(current)
  }
  window.addEventListener('pointerdown', kick, { capture: true, once: true })
  window.addEventListener('keydown', kick, { capture: true, once: true })
}

/** 调试口：看当前是不是真的在响（验收脚本用） */
export function debugState(): { track: BgmTrack | null; playing: boolean; volume: number } {
  return {
    track: current,
    playing: player !== null && !player.paused,
    volume: player?.volume ?? 0,
  }
}
