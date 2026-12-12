import type { Assemble, PartTable } from './part6'
import { partBehaviorKey, partProfile, parentOfPath } from './partRules6.mjs'

/**
 * 54 号 · 打击特效 V1（P1a）：弹丸形态由整条装配链合成。
 *
 * 三层各管一段，互不覆盖（54 号 §3.1）：
 *   · 轨迹（track）  ← 动力件（投石机 = 抛物线）
 *   · 能量外观（glow）← 载体/场件（箭矢=细线、激光=脉冲、电流=电弧、等离子=束）
 *   · 弹丸实体（body）← 链上最外的弹体件（重石=大而慢、钢珠=小珠）
 *
 * 修饰件（穿透/分裂/连发/多发）只叠加，不改基底；冲突只有一条：轨迹优先于外观。
 * 形态在开火那一刻快照进 Projectile，之后换件不影响已经在飞的弹丸。
 */

export type FormTrack = 'line' | 'arc'
export type FormGlow = 'thin' | 'arc' | 'pulse' | 'plasma' | 'inherit'
export type FormBody = 'arrow' | 'stone' | 'pellet' | 'spark'
/** 51 A32：追踪两档。none = 普通追踪（现状，每帧直指目标） */
export type FormHoming = 'none' | 'continuous' | 'once'

export interface Form {
  track: FormTrack
  glow: FormGlow
  body: FormBody
  /** 弹速倍率（重石 0.55、激光 3.2） */
  speedMul: number
  /** 线宽倍率（重石 4、激光 2） */
  widthMul: number
  /** 拖尾长度（格）；0 = 不画尾巴（激光） */
  trail: number
  /** 54 号 V10：装药弹头 + 火药 → 命中爆炸环 */
  explosive: boolean
  /** 燃油罐附槽装了点火件；碰撞前不产生明火。 */
  igniter?: boolean
  /** 54 号 V10：再挂钢珠 → 散 8 颗小珠（每颗都算一次小命中） */
  shrapnel: number
  /** 51 A32 蕴能晶体：下游弹体伤害倍率（1 + 0.15 × 场层数） */
  damageMul: number
  damageKind?: import('./damageFeedback').DamageKind
  /** 51 A32 抑制器：命中半径倍率（0.85） */
  hitRadiusMul: number
  /** 51 A32 弹道追踪：持续 = 每帧限转；单次 = 出手定死方向；none = 出手定死（预判） */
  homing: FormHoming
  /**
   * 58 号 M-77（Terry：「每个附槽只管宿主节点」）：
   * 装配链上**每个节点各自的追踪档位**，从载体根往下排。
   * 穿透一次就往下一段走 —— 箭矢附槽装了持续追踪、穿透节点没装，
   * 那么穿过去之后这一发就只直飞，不许再拐弯。
   * 长度为 1 或整条链都没装追踪时可以省略（按 `homing` 处理）。
   */
  homingStages?: FormHoming[]
  /** 抛物线高度系数（控制点抬起 = 距离 × arcHeight）；投石机 0.45 */
  arcHeight: number
  /** 56 V16–V24：形态专属标记（件名 → 形态表里给） */
  rail: boolean
  spear: boolean
  prism: boolean
  jar: boolean
  ice: boolean
  net: boolean
  ion: boolean
  focus: boolean
  breath: boolean
  /**
   * N19：链上有等离子体 → 弹体中心再叠一层亮芯（电弧内芯加粗成 2px 亮白）。
   * 等离子体**不再抢 glow**，只贡献这个标记 + 弹速 / 线宽（封顶 2）。
   */
  plasmaCore: boolean
  /** 56 V22：三个批 3a 修饰件的签名 */
  bounce: boolean
  brake: boolean
  armorCore: boolean
}

/** 没有任何件时的基线：细箭 */
export const DEFAULT_FORM: Form = {
  track: 'line',
  glow: 'thin',
  body: 'arrow',
  speedMul: 1,
  widthMul: 1,
  trail: 0.25,
  explosive: false,
  shrapnel: 0,
  damageMul: 1,
  hitRadiusMul: 1,
  homing: 'none',
  arcHeight: 0.45,
  rail: false,
  spear: false,
  prism: false,
  jar: false,
  ice: false,
  net: false,
  ion: false,
  focus: false,
  breath: false,
  plasmaCore: false,
  bounce: false,
  brake: false,
  armorCore: false,
}

/**
 * 件名 → 形态片段。和 MECH6_BY_NAME 同构：加件只加一行，不写 if/else 长链。
 * 数值与 54 号 §5.1 一致；觉得慢/快改数值，不改形态。
 */
export const FORM_BY_NAME: Record<string, Partial<Form>> = {
  制式箭矢: { glow: 'thin', body: 'arrow' },
  训练箭矢: { glow: 'thin', body: 'arrow', widthMul: 0.8, speedMul: 0.9 },
  重石: { body: 'stone', speedMul: 0.55, widthMul: 4, trail: 0.7 },
  钢珠: { body: 'pellet', speedMul: 1.15, widthMul: 0.8, trail: 0.2 },
  投石机: { track: 'arc' },
  // 55/56 批 1：动力件（三脚支架是纯平台，不进形态表）
  气压风箱: { track: 'line', speedMul: 1.35, widthMul: 0.75, trail: 0.18 },
  磁轨加速器: { track: 'line', speedMul: 3.0, widthMul: 0.6, trail: 0.55, rail: true },
  配重抛臂: { track: 'arc', speedMul: 0.6, widthMul: 1.5, trail: 0.6, arcHeight: 0.65 },
  // 55/56 批 2：弹体 + 能量链（形态数值照 56 号 §二，一个字没改）
  标枪: { body: 'arrow', speedMul: 1.25, widthMul: 0.6, trail: 0.35, spear: true },
  燃油罐: { body: 'stone', speedMul: 0.8, widthMul: 2.4, trail: 0.55, jar: true },
  冰锥: { body: 'spark', speedMul: 1.05, widthMul: 0.8, trail: 0.2, ice: true },
  捕网: { body: 'spark', speedMul: 0.9, widthMul: 1.6, trail: 0.15, net: true },
  // 58 号 Q14（Terry 批「摘掉」）：谐振腔**不再**把整颗弹体变成等离子三道线。
  // 56 号 §二本来就写着「不自己画弹丸，只在发射前呼吸」，之前 `glow:'plasma'` 抢了弹体形态。
  // 现在它只留 breath 标记 + 机制（charge：射程 +0.6 格 / 蓄力 0.4s）。
  谐振腔: { breath: true },
  聚焦环: { glow: 'pulse', speedMul: 2.2, widthMul: 0.55, trail: 0, focus: true },
  离子束: { glow: 'plasma', speedMul: 2.4, widthMul: 0.8, trail: 0.15, ion: true },
  集束电流: { glow: 'arc', trail: 0.12 },
  // 2026-11-11 17:0x Terry：「激光线太粗了」。
  // 2 → 1.2：白芯 1.2px、外晕 3.6px（原来 2 / 5，一个格子才 36px，5px 的光柱像根棍）。
  // 细白芯 + 更宽更淡的外晕 = 还是"最亮的一条线"，但不再是粗棍。
  高压激光束: { glow: 'pulse', speedMul: 3.2, widthMul: 1.2, trail: 0 },
  // N19（Terry：「集束电流+等离子体射出来的是高压石头是吧？？？电流啊！应该是闪电」）：
  //   等离子体仍标 plasma 档（参与弹速/线宽），但**不再决定视觉 glow** ——
  //   上方有集束电流时由 arc 优先；它只额外给 plasmaCore（弹体中心亮芯）。
  //   线宽仍是 3 倍，composeForm 里遇到 plasmaCore 会封顶到 2.0。
  等离子体: { glow: 'plasma', plasmaCore: true, speedMul: 1.8, widthMul: 3, trail: 0.3 },
  序流: { glow: 'inherit' },
  // 58 号 N10：「回响」不自己画弹体，完全沿宿主（空片段只占位，机制在 MECH6_BY_NAME）。
  回响: {},
  // 配件种群 A 批（1★ 打底）：木架/粗绳是纯结构，只沿宿主；碎石弹用石弹形态（轻、略慢）。
  木架: { glow: 'inherit' },
  碎石弹: { body: 'stone', widthMul: 0.7, speedMul: 0.9 },
  // 配件种群 B 批（2★ 结构）
  滑轨座: { glow: 'inherit' },
  钟摆臂: { track: 'arc', speedMul: 0.6, widthMul: 1.4, trail: 0.5, arcHeight: 0.7 },
  铁蒺藜: { body: 'pellet', speedMul: 1.05, widthMul: 1.4, trail: 0.1 },
  // 配件种群 C 批（3★ 基座）
  双联弓臂: { body: 'arrow', speedMul: 1.1, widthMul: 0.9, trail: 0.25 },
  铆钉喷筒: { body: 'pellet', speedMul: 0.8, widthMul: 1.7, trail: 0.4 },
  棱镜座: { glow: 'pulse', trail: 0.1 },
  裂空弓: { body: 'arrow', speedMul: 1.2, widthMul: 0.85, trail: 0.3 },
  // 配件种群 E 批（3★ 平台基座）：纯平台，只沿宿主,
}

export function formOf(partName: string): Partial<Form> | null {
  return FORM_BY_NAME[partName] ?? null
}

/**
 * N19：glow 的争夺按**能量源优先级**，不再比装配深度。
 *   arc（集束电流）> pulse（高压激光束 / 聚焦环）> plasma（离子束）> thin（默认）
 * 链上只要出现更高优先级的源就取它；等离子体不参与争夺（见 FORM_BY_NAME）。
 */
const GLOW_RANK: Record<FormGlow, number> = { thin: 0, inherit: 1, plasma: 2, pulse: 3, arc: 4 }
const BODY_RANK: Record<FormBody, number> = { arrow: 0, spark: 1, pellet: 2, stone: 3 }

interface Entry {
  id: string
  name: string
  path: string
  /** 1 = 根件，2 = 第 2 层…… */
  depth: number
}

/**
 * 合成一颗弹丸的形态。
 *
 * 由战斗传入共用规则筛过的树，平台不会把载体变成另一种弹体。
 */
export function composeForm(asm: Assemble, table: PartTable): Form {
  const byId = new Map(table.parts.map((p) => [p.id, p]))
  const entries: Entry[] = []
  const take = (path: string, id: string | null | undefined): void => {
    if (!id) return
    const part = byId.get(id)
    if (part) entries.push({ id, name: partBehaviorKey(part), path, depth: path.split('/').length })
  }
  take('w', asm.roots.power)
  take('c', asm.roots.carrier)
  for (const [path, id] of Object.entries(asm.tree)) {
    if (!path.startsWith('p/')) take(path, id)
  }

  let trackPart: { id: string; form: Partial<Form>; depth: number } | null = null
  /** N19 视觉：按能量源优先级选（arc > pulse > plasma > thin），只决定「画成什么」 */
  let glowPart: { id: string; form: Partial<Form>; depth: number } | null = null
  /**
   * N19 数值：仍按原「越深越靠外」的规则选。
   * 把「画成什么」和「弹速/线宽取谁」拆开，换视觉时不会顺手改数值（只改表现）。
   */
  let statPart: { id: string; form: Partial<Form>; depth: number } | null = null
  let bodyPart: { id: string; form: Partial<Form>; depth: number } | null = null

  for (const e of entries) {
    const form = FORM_BY_NAME[e.name]
    if (!form) continue
    // 动力根的激光在引导载体。光束的弹速、宽度与拖尾只在发出光束时生效。
    if (e.path === 'w' && e.name === '高压激光束') continue
    const inPowerBranch = e.path === 'w' || e.path.startsWith('w/')
    if (inPowerBranch && form.track && (!trackPart || e.depth >= trackPart.depth)) {
      trackPart = { id: e.id, form, depth: e.depth }
    }
    if (form.glow) {
      // N19 视觉：只比能量源优先级，不比深度 —— 深处的等离子体不能再把集束电流的 arc 盖掉
      if (
        !glowPart ||
        GLOW_RANK[form.glow] > GLOW_RANK[glowPart.form.glow as FormGlow]
      ) {
        glowPart = { id: e.id, form, depth: e.depth }
      }
      // N19 数值：沿用旧口径（深度优先，同深度比档位）
      if (
        !statPart ||
        e.depth > statPart.depth ||
        (e.depth === statPart.depth &&
          GLOW_RANK[form.glow] > GLOW_RANK[statPart.form.glow as FormGlow])
      ) {
        statPart = { id: e.id, form, depth: e.depth }
      }
    }
    if (form.body) {
      const cur = bodyPart
      const rank = BODY_RANK[form.body]
      if (
        !cur ||
        e.depth > cur.depth ||
        (e.depth === cur.depth && rank > BODY_RANK[cur.form.body as FormBody])
      ) {
        bodyPart = { id: e.id, form, depth: e.depth }
      }
    }
  }

  const track = (trackPart?.form.track as FormTrack | undefined) ?? 'line'
  const glow = (glowPart?.form.glow as FormGlow | undefined) ?? 'thin'
  const body = (bodyPart?.form.body as FormBody | undefined) ?? 'arrow'
  // 同一件既是能量外观又是弹体时只算一次（训练箭矢否则会被乘两遍）
  const samePart = statPart !== null && bodyPart !== null && statPart.id === bodyPart.id
  // N19：链上有等离子体 → 弹体中心叠亮芯；线宽封顶 2.0（原来 3 倍粗，看着像高压石头）
  const plasmaCore = entries.some((e) => FORM_BY_NAME[e.name]?.plasmaCore === true)
  let speedMul =
    (statPart?.form.speedMul ?? 1) *
    (samePart ? 1 : (bodyPart?.form.speedMul ?? 1)) *
    (trackPart?.form.speedMul ?? 1)
  let widthMul =
    (statPart?.form.widthMul ?? 1) *
    (samePart ? 1 : (bodyPart?.form.widthMul ?? 1)) *
    (trackPart?.form.widthMul ?? 1)
  if (plasmaCore) widthMul = Math.min(2, widthMul)
  const trail =
    bodyPart?.form.trail ??
    trackPart?.form.trail ??
    statPart?.form.trail ??
    DEFAULT_FORM.trail

  // 51 A32：附槽件的保底效果（提案，55 号 §七）
  //   反曲 = 这一发弹速 ×1.15；抑制器 = 命中半径 ×0.85；两个追踪改转向方式
  let hitRadiusMul = 1
  // 58 号 M-77：附槽只管宿主节点。
  //   原来这里是 `Object.values(asm.slots)` 一把梭 —— 附槽挂在哪个节点上都一样生效，
  //   于是"制式箭矢"附槽里的持续追踪会顺带把下游的穿透弹也变成追踪弹。
  //   现在先算出装配链（载体根 → 子件 → 子件的子件…），再逐节点查它**自己**的附槽。
  //   老存档里的 Assemble 可能连 slots 都没有（T9.1 那版只有 baseId），这里统一兜一下，
  //   否则 fire() 里一伸手就是 "Cannot read properties of undefined"。
  const slotsOf = asm.slots ?? {}
  const chain: string[] = ['c']
  {
    let cur = 'c'
    for (;;) {
      const kids = Object.keys(asm.tree ?? {})
        .filter((k) => parentOfPath(k) === cur)
        .sort((a,b) => a.localeCompare(b, 'en', {numeric:true}))
      if (kids.length === 0) break
      cur = kids[0]
      chain.push(cur)
    }
  }
  const keyOf = (id: string) => { const p = byId.get(id); return p && partBehaviorKey(p) }
  const homingAt = (path: string): FormHoming => {
    let h: FormHoming = 'none'
    for (const sid of slotsOf[path] ?? []) {
      const name = keyOf(sid)
      if (name === '弹道追踪-持续') h = 'continuous'
      else if (name === '弹道追踪-单次' && h === 'none') h = 'once'
    }
    return h
  }
  const stageList: FormHoming[] = []
  for (const path of chain) {
    const part = byId.get(path === 'c' ? asm.roots.carrier ?? '' : asm.tree[path] ?? '')
    const shape = partProfile(part).shape
    const homing = homingAt(path)
    if (stageList.length && (shape === 'multishot' || shape === 'burst')) {
      // 多发与连发都在这次出手时产生，不会等到穿过第一位敌人。
      if (homing !== 'none') stageList[stageList.length - 1] = homing
    } else {
      stageList.push(homing)
    }
  }
  // 整条链都没装追踪就不存这张表（基线形态保持与 DEFAULT_FORM 逐字段一致）
  const homingStages: FormHoming[] | undefined = stageList.some((h) => h !== 'none') ? stageList : undefined
  const homing: FormHoming = stageList[0] ?? 'none'
  // 速度 / 命中半径仍是全链共用：它们在**发射瞬间**定死，飞行中途突变反而像 bug
  for (const ids of Object.values(slotsOf)) {
    for (const sid of ids) {
      const name = keyOf(sid)
      if (name === '反曲') speedMul *= 1.15
      if (name === '抑制器') hitRadiusMul *= 0.85
    }
  }

  // 51 A32 蕴能晶体：场件，越深越足 —— 数它上面有几层 self 含「场」的祖先
  const idAt = (path: string): string | undefined => {
    if (path === 'p') return asm.roots.platform ?? undefined
    if (path === 'w') return asm.roots.power ?? undefined
    if (path === 'c') return asm.roots.carrier ?? undefined
    return asm.tree[path]
  }
  let damageMul = 1
  for (const [path, id] of Object.entries(asm.tree)) {
    if (keyOf(id) !== '蕴能晶体') continue
    let layers = 0
    let cur = path
    while (cur.includes('/')) {
      cur = cur.slice(0, cur.lastIndexOf('/'))
      if (byId.get(idAt(cur) ?? '')?.self.includes('场')) layers++
    }
    damageMul *= 1 + 0.15 * layers
  }

  // 54 号 V10：装药弹头是容器，命中表现由它附槽里的火药/钢珠决定
  let explosive = false
  let shrapnel = 0
  for (const [path, id] of Object.entries(asm.tree)) {
    if (keyOf(id) !== '装药弹头') continue
    let powder = false
    let steel = false
    for (const sid of slotsOf[path] ?? []) {
      const name = keyOf(sid)
      if (name === '火药') powder = true
      if (name === '钢珠') steel = true
    }
    if (powder) {
      explosive = true
      if (steel) shrapnel = 8
    }
  }

  const jarHosts = ['c', ...Object.keys(asm.tree)].filter(path => keyOf(idAt(path) ?? '') === '燃油罐')
  const igniter = jarHosts.some(path => (slotsOf[path] ?? []).some(id => keyOf(id) === '火药'))
  const arcHeight = trackPart?.form.arcHeight ?? DEFAULT_FORM.arcHeight
  const flag = (key: keyof Form): boolean => entries.some((e) => FORM_BY_NAME[e.name]?.[key] === true)
  return {
    track, glow, body, speedMul, widthMul, trail, explosive, shrapnel,
    ...(igniter ? { igniter } : {}),
    damageMul, hitRadiusMul, homing, homingStages, arcHeight,
    rail: flag('rail'), spear: flag('spear'), prism: flag('prism'), jar: flag('jar'),
    ice: flag('ice'), net: flag('net'), ion: flag('ion'), focus: flag('focus'), breath: flag('breath'),
    plasmaCore,
    bounce: entries.some((e) => e.name === '弹跳'),
    brake: entries.some((e) => e.name === '制动索'),
    armorCore: entries.some((e) => e.name === '破甲弹芯'),
  }
}
