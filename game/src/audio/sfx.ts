// 音效引擎（T7）：**全部现场合成**，不引任何音频文件。
//
// 为什么不放 mp3：成品是一个自包含的 `dist/存序无终.html`，外链素材要么 404、
// 要么得 base64 内联把文件撑到几 MB。这里用 WebAudio 的振荡器 + 噪声，
// 每种音效十几行，加起来不到 10KB，还能随参数微微变调（同一种音不呆板）。
//
// 音色基调：冷、干、脆。少量正弦打底，噪声只做"擦"和"碎"，不用混响，
// 免得和 BGM 打架（BGM 的提示词另见 塔防设定/）。

import type { ScheduleTitleCue, TitleSoundBeat } from '../game/scheduleTitles'
import type { SfxCue } from '../core/types'

export type SfxName =
  | 'click'
  | 'open'
  | 'uiOpen'
  | 'select'
  | 'back'
  | 'confirm'
  | 'purchase'
  | 'reject'
  | 'close'
  | 'grow'
  | 'equip'
  | 'build'
  | 'hit'
  | 'kill'
  | 'towerHit'
  | 'towerDown'
  | 'anchorHit'
  | 'breath'
  | 'shatter'
  | 'win'
  | 'lose'

let ac: AudioContext | null = null
let master: GainNode | null = null
let noiseBuf: AudioBuffer | null = null
/** 开关的唯一真相在存档 settings.sfx 里，这里只是运行时的镜像（App 每次变化都会同步过来） */
let enabled = true
let volume = 80
let armed = false
/** N16：星级安装音单独计时，和 play('equip') 共用开关/节流机制但互不吞声 */
const EQUIP_STAR = 'equipStar'
type ThrottleKey = SfxName | typeof EQUIP_STAR
const lastAt = new Map<ThrottleKey, number>()

export function isEnabled(): boolean {
  return enabled
}

export function setVolume(v: number): void {
  volume = Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 80
  if (master && ac) master.gain.setTargetAtTime(enabled ? volume * 0.0135 : 0, ac.currentTime, 0.015)
}

export function setEnabled(v: boolean): void {
  if (enabled === v) return
  enabled = v
  if (master && ac) master.gain.setTargetAtTime(v ? volume * 0.0135 : 0, ac.currentTime, 0.015)
  if (v) {
    ensure()
    // Re-enabling the UI sound gets a quiet confirmation, not a gameplay install cue.
    play('confirm')
  }
}

/** 固定种子的白噪声：同一份缓冲反复用，不为每次音效新建 buffer */
function buildNoise(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  let s = 0x2f6e2b1
  for (let i = 0; i < len; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    data[i] = (s / 0x7fffffff) * 2 - 1
  }
  return buf
}

function ensure(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (ac) {
    if (ac.state === 'suspended') void ac.resume()
    return ac
  }
  type WithWebkit = Window & { webkitAudioContext?: typeof AudioContext }
  const Ctor = window.AudioContext ?? (window as WithWebkit).webkitAudioContext
  if (!Ctor) return null
  ac = new Ctor()
  master = ac.createGain()
  master.gain.value = enabled ? volume * 0.0135 : 0
  master.connect(ac.destination)
  noiseBuf = buildNoise(ac)
  return ac
}

/**
 * 浏览器不允许在用户手势之前出声：第一次点击/按键时把上下文建起来。
 * 只装一次，用 capture 抢在业务事件前面，免得第一声被吞掉。
 */
export function armAudio(): void {
  if (armed || typeof window === 'undefined') return
  armed = true
  const kick = (): void => {
    ensure()
  }
  window.addEventListener('pointerdown', kick, { capture: true, once: true })
  window.addEventListener('keydown', kick, { capture: true, once: true })
}

interface ToneOpts {
  freq: number
  /** 滑到的频率（省略 = 不滑） */
  to?: number
  dur: number
  gain: number
  type?: OscillatorType
  /** 相对现在的延迟（秒） */
  at?: number
}

function tone(o: ToneOpts): void {
  const ctx = ensure()
  if (!ctx || !master) return
  const t0 = ctx.currentTime + (o.at ?? 0)
  const osc = ctx.createOscillator()
  osc.type = o.type ?? 'sine'
  osc.frequency.setValueAtTime(o.freq, t0)
  if (o.to !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + o.dur)
  }
  const g = ctx.createGain()
  const peak = Math.max(0.001, o.gain)
  const attack = Math.min(0.012, o.dur * 0.3)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur)
  osc.connect(g)
  g.connect(master)
  osc.start(t0)
  osc.stop(t0 + o.dur + 0.02)
}

interface HissOpts {
  dur: number
  freq: number
  to?: number
  gain: number
  type?: BiquadFilterType
  q?: number
  at?: number
}

function hiss(o: HissOpts): void {
  const ctx = ensure()
  if (!ctx || !master || !noiseBuf) return
  const t0 = ctx.currentTime + (o.at ?? 0)
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf
  src.loop = true
  const f = ctx.createBiquadFilter()
  f.type = o.type ?? 'bandpass'
  f.frequency.setValueAtTime(o.freq, t0)
  if (o.to !== undefined) {
    f.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + o.dur)
  }
  f.Q.value = o.q ?? 1
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(Math.max(0.001, o.gain), t0 + Math.min(0.03, o.dur * 0.3))
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur)
  src.connect(f)
  f.connect(g)
  g.connect(master)
  src.start(t0)
  src.stop(t0 + o.dur + 0.05)
}

/** 每种音效的配方。全部"短促 + 干脆"，没有长尾，不糊成一片 */
const VOICES: Record<SfxName, () => void> = {
  // Shell UI: short, quiet cues with distinct semantic contours.
  click: () => {
    tone({ freq: 1180, to: 860, dur: 0.045, gain: 0.1, type: 'triangle' })
    hiss({ dur: 0.018, freq: 3200, q: 0.8, gain: 0.05 })
  },
  open: () => {
    hiss({ dur: 0.26, freq: 380, to: 2400, q: 0.7, gain: 0.055 })
    tone({ freq: 110, to: 168, dur: 0.2, gain: 0.07 })
  },
  uiOpen: () => {
    hiss({ dur: 0.12, freq: 420, to: 1500, q: 0.7, gain: 0.035 })
    tone({ freq: 310, to: 520, dur: 0.12, gain: 0.045, type: 'triangle' })
  },
  select: () => {
    tone({ freq: 760, to: 980, dur: 0.055, gain: 0.045, type: 'triangle' })
  },
  back: () => {
    tone({ freq: 520, to: 300, dur: 0.11, gain: 0.045, type: 'triangle' })
    hiss({ dur: 0.07, freq: 1100, to: 420, q: 0.7, gain: 0.025 })
  },
  confirm: () => {
    tone({ freq: 680, dur: 0.055, gain: 0.042, type: 'triangle' })
    tone({ freq: 1020, dur: 0.075, gain: 0.032, type: 'triangle', at: 0.045 })
  },
  purchase: () => {
    tone({ freq: 560, dur: 0.06, gain: 0.047, type: 'triangle' })
    tone({ freq: 840, dur: 0.09, gain: 0.043, type: 'triangle', at: 0.04 })
    tone({ freq: 1320, dur: 0.13, gain: 0.035, type: 'triangle', at: 0.08 })
  },
  reject: () => {
    tone({ freq: 260, to: 190, dur: 0.12, gain: 0.04, type: 'triangle' })
  },
  close: () => {
    hiss({ dur: 0.2, freq: 2000, to: 320, q: 0.7, gain: 0.05 })
    tone({ freq: 150, to: 92, dur: 0.18, gain: 0.06 })
  },
  // 生长：一节一节往上，像结晶顶出来
  grow: () => {
    tone({ freq: 880, to: 1320, dur: 0.085, gain: 0.06, type: 'triangle' })
    tone({ freq: 2637, dur: 0.26, gain: 0.022, at: 0.02 })
  },
  equip: () => {
    tone({ freq: 620, dur: 0.05, gain: 0.075, type: 'triangle' })
    tone({ freq: 950, dur: 0.1, gain: 0.06, type: 'triangle', at: 0.05 })
  },
  // 战斗
  build: () => {
    tone({ freq: 150, to: 66, dur: 0.22, gain: 0.14 })
    hiss({ dur: 0.05, freq: 3100, q: 1.4, gain: 0.055, at: 0.01 })
  },
  hit: () => {
    hiss({ dur: 0.032, freq: 2400, q: 1.6, gain: 0.05 })
  },
  kill: () => {
    // 只比 hit 厚一点点：低一档的音高 + 一条很短的气尾。
    // 以前是 0.085 + 一整套 1400→380 的噪声扫，连杀时像在耳边撕纸（用户说"有点吵"）。
    tone({ freq: 300, to: 132, dur: 0.11, gain: 0.05, type: 'triangle' })
    hiss({ dur: 0.085, freq: 1700, to: 620, q: 0.8, gain: 0.026 })
  },
  // 熵体啃塔：闷木头 + 一点金属
  towerHit: () => {
    tone({ freq: 176, to: 98, dur: 0.09, gain: 0.09, type: 'square' })
    hiss({ dur: 0.06, freq: 720, q: 0.6, gain: 0.045 })
  },
  towerDown: () => {
    tone({ freq: 112, to: 36, dur: 0.55, gain: 0.15 })
    hiss({ dur: 0.5, freq: 1100, to: 120, q: 0.5, gain: 0.075 })
  },
  // 序锚被啃：低频闷击 + 两个差频正弦，听着"不对"
  anchorHit: () => {
    tone({ freq: 62, to: 42, dur: 0.42, gain: 0.16 })
    tone({ freq: 233, dur: 0.3, gain: 0.045 })
    tone({ freq: 247, dur: 0.3, gain: 0.042 })
  },
  // 吐息：吸气 → 冲刷，1.4 秒的大扫
  breath: () => {
    hiss({ dur: 0.55, freq: 180, to: 2600, q: 0.6, gain: 0.08 })
    hiss({ dur: 1.1, freq: 2800, to: 150, q: 0.45, gain: 0.07, at: 0.5 })
    tone({ freq: 54, to: 30, dur: 1.3, gain: 0.12, at: 0.08 })
  },
  // 碎裂：高频碎屑 + 一串下坠的晶片 + 一记闷底
  shatter: () => {
    hiss({ dur: 0.5, freq: 5200, q: 0.35, gain: 0.11 })
    hiss({ dur: 0.42, freq: 1800, to: 280, q: 0.8, gain: 0.09 })
    tone({ freq: 88, to: 28, dur: 0.7, gain: 0.18 })
    const shards = [1760, 1480, 1230, 980, 820]
    shards.forEach((f, i) => {
      tone({ freq: f, to: f * 0.62, dur: 0.16, gain: 0.04, type: 'triangle', at: 0.035 * i })
    })
  },
  win: () => {
    const chord = [392, 494, 587, 784]
    chord.forEach((f, i) => {
      tone({ freq: f, dur: 1.5, gain: 0.05, type: 'triangle', at: 0.09 * i })
    })
  },
  lose: () => {
    const chord = [165, 139, 110]
    chord.forEach((f, i) => {
      tone({ freq: f, to: f * 0.94, dur: 1.8, gain: 0.07, at: 0.16 * i })
    })
  },
}

/** 同一类音效的最小间隔（秒）：10 倍速下一帧能出几十次命中，不限就成噪音了 */
const GAP: Partial<Record<ThrottleKey, number>> = {
  click: 0.035,
  uiOpen: 0.08,
  select: 0.05,
  back: 0.08,
  confirm: 0.08,
  purchase: 0.08,
  reject: 0.12,
  grow: 0.045,
  hit: 0.05,
  kill: 0.075,
  towerHit: 0.07,
  anchorHit: 0.11,
  build: 0.06,
  equipStar: 0.06,
}

export function play(name: SfxName): void {
  if (!enabled || volume === 0) return
  const now = typeof performance !== 'undefined' ? performance.now() / 1000 : 0
  const gap = GAP[name] ?? 0
  const prev = lastAt.get(name) ?? -1
  if (gap > 0 && now - prev < gap) return
  lastAt.set(name, now)
  VOICES[name]?.()
}

// ---- N16：安装音随星级变重（专用入口，play('equip') 原样保留） ----

export interface EquipVoice {
  /** 相对音量：1★ 0.55 → 5★ 1.0 */
  volume: number
  /** 基频倍率：1★ 1.00 → 5★ 0.82（越高星越沉，不是越尖） */
  pitch: number
  /** 叠层数：1 = 单层，2 = +五度，3 = +八度 */
  layers: number
  /** 总时长（秒）：1★ 0.09 → 5★ 0.20 */
  dur: number
  /** 低频尾时长（秒）：只有 5★ 有，0 = 无 */
  tail: number
}

/**
 * 星级 → 合成参数（纯函数，方便单测）。
 * 星级夹紧到 1..5：0 与 9 都落在端点，不会因为怪输入改变音色。
 */
export function equipVoice(star: number): EquipVoice {
  const s = Number.isFinite(star) ? Math.min(5, Math.max(1, Math.round(star))) : 1
  const t = (s - 1) / 4
  return {
    volume: 0.55 + 0.45 * t,
    pitch: 1 - 0.18 * t,
    layers: s >= 4 ? 3 : s >= 3 ? 2 : 1,
    dur: 0.09 + 0.11 * t,
    tail: s >= 5 ? 0.12 : 0,
  }
}

/** 安装成功的音：全部现场合成，越高的星越沉、越厚、越长 */
export function playEquip(star: number): void {
  if (!enabled || volume === 0) return
  const now = typeof performance !== 'undefined' ? performance.now() / 1000 : 0
  const gap = GAP[EQUIP_STAR] ?? 0
  const prev = lastAt.get(EQUIP_STAR) ?? -1
  if (gap > 0 && now - prev < gap) return
  lastAt.set(EQUIP_STAR, now)

  const v = equipVoice(star)
  // 现有 equip 尾音落在 950Hz 一带；基频取 620，5★ 沉到 ~508Hz
  const f = 620 * v.pitch
  const peak = v.volume * 0.09
  tone({ freq: f, dur: v.dur, gain: peak, type: 'triangle' })
  if (v.layers >= 2) {
    // 五度：让厚度上来，但音量压在主音之下
    tone({ freq: f * 1.5, dur: v.dur * 0.85, gain: peak * 0.55, type: 'triangle', at: v.dur * 0.06 })
  }
  if (v.layers >= 3) {
    // 八度：4★ 起加，负责"亮"的那一层
    tone({ freq: f * 2, dur: v.dur * 0.7, gain: peak * 0.38, type: 'triangle', at: v.dur * 0.1 })
  }
  if (v.tail > 0) {
    // 5★ 的"咚"：120ms 低频尾，收在整套音的后半程
    tone({ freq: Math.max(40, f * 0.28), dur: v.tail, gain: peak * 0.55, at: v.dur * 0.45 })
  }
}

/** 模拟层给出的音效提示：只挑这几类，其余（击杀特效之类）交给渲染层 */
const CUE_MAP: Record<SfxCue['kind'], SfxName | null> = {
  hit: 'hit',
  kill: 'kill',
  towerHit: 'towerHit',
  towerDown: 'towerDown',
  anchorHit: 'anchorHit',
  build: 'build',
  breath: 'breath',
  shatter: 'shatter',
}

/** 一帧最多播几条：再多也听不清，只会糊成一团 */
const MAX_PER_FRAME = 5

export function playCues(cues: SfxCue[]): void {
  if (!enabled || volume === 0 || cues.length === 0) return
  let n = 0
  for (const c of cues) {
    if (n >= MAX_PER_FRAME) break
    const name = CUE_MAP[c.kind]
    if (!name) continue
    const before = lastAt.get(name)
    play(name)
    if (lastAt.get(name) !== before) n++
  }
}

export function playEnd(won: boolean): void {
  play(won ? 'win' : 'lose')
}

/** The title has its own rhythm, so it shares the SFX master but not combat/UI throttles. */
export function playTitleBeat(cue: ScheduleTitleCue, beat: TitleSoundBeat): void {
  if (!enabled || volume === 0 || ensure()?.state !== 'running') return
  const day = cue.scope === 'day'
  const root = day ? 294 : 196
  const weight = { brief: 1, grand: 1.3, epic: 1.6 }[cue.tier]
  switch (beat.kind) {
    case 'enter':
      tone({ freq: root * (day ? .75 : 1.33), to: root, gain: .10, dur: .29, type: 'triangle' })
      if (cue.tier !== 'brief') {
        tone({ freq: root / 2, to: root / 2, gain: .14, dur: .44 })
        tone({ freq: root * 1.5, gain: .055, dur: .35 })
      }
      if (cue.tier === 'epic') {
        tone({ freq: 106, to: 46, gain: .21, dur: .55 })
        hiss({ freq: 1560, to: 300, dur: .32, gain: .075 })
      }
      break
    case 'sweep':
      hiss({ freq: 950, to: day ? 3400 : 2100, dur: .17, gain: .042 * weight })
      break
    case 'note': {
      const offsets = [0, 2, 4, 7, 9, 12]
      const freq = root * 2 * 2 ** ((day ? 1 : -1) * (offsets[beat.index] ?? 0) / 12)
      tone({ freq: freq * 1.06, to: freq, gain: .056 * weight, dur: .13 })
      break
    }
    case 'exit':
      tone({ freq: root, to: root * .75, dur: .12, gain: .04 })
      break
  }
}
