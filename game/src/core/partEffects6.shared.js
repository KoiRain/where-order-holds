// 游戏和构造台共用这一份；经典脚本入口保留本地文件绑定模式。
;(() => {
const {partBehaviorKey} = globalThis[Symbol.for('cunxu.partRules6')]

const MECH6_BY_NAME = {
  '属性晶核-低能': { slow: { pct: 0.2, time: 0.8 }, haste: { mul: 1.08 } },
  穿透: { pierce: { count: 2 } },
  连发: { burst: { n: 4 } },
  // 54 号 V9：多发是「同时出 2+ 发、扇面 8°」，不是连发的时间序列
  多发: { multishot: { n: 4, spread: 0.1396 } },
  // 58 号 M-77（Terry）：「分裂就是主箭矢遇敌消失后变成两个或以上的箭，朝不同随机角度继续移动」
  // 以前这里写的是 splash targets 2 —— 那是"一发同时伤两个"，弹丸命中就没了，看着也不像分裂。
  分裂: { split: { n: 2, spread: 0.7, ratio: 0.55 } },
  等离子体: { splash: { targets: 2 } },
  // 54 号 §5.2：集束电流自带弹跳（不装穿透也能跳一次；装了穿透见 fire 里的 V5b 转换）
  集束电流: { chain: { count: 2, radius: 2, falloff: 0.3 } },
  // 55 号批 1：动力件（三脚支架纯结构，不给机制，靠 3 口 0 附槽立住）
  气压风箱: { burst: { n: 2, spacing: 0.06 } },
  磁轨加速器: { pierce: { count: 2, falloff: 0.2 } },
  配重抛臂: { charge: { range: 0.8, delay: 0.3 } },
  // 55/56 批 2：弹体 + 三件能量链 —— 全是现成键，没加一个机制
  标枪: { pierce: { count: 3, falloff: 0.25, lastFalloff: 0.5 } },
  燃油罐: { splash: { targets: 3, radius: 1, ratio: 0.45 } },
  捕网: { slow: { pct: 0.85, time: 1.5, radius: 0.8 } },
  谐振腔: { charge: { range: 0.6, delay: 0.4, hold: 1 } },
  聚焦环: { pierce: { count: 2, falloff: 0.15 } },
  离子束: { burst: { n: 3, spacing: 0.05, reload: 0.25 } },
  // 55/56 批 3a：四件（弹跳/制动索/破甲弹芯/拉弦器）—— 全用现成键
  弹跳: { chain: { count: 2, radius: 2, falloff: 0.4 } },
  制动索: { knock: { distance: 0.3 } },
  破甲弹芯: { mark: { time: 2.5, bonus: 0.3 } },
  拉弦器: { burst: { n: 2, reload: 0.2 } },
  // 55/56 批 3b（58 号 Q5：Terry 2026-11-11 批「都批」）—— 两件各要一处扩展
  散热片: { haste: { mul: 0.85 } },
  延时引信: { splash: { targets: 2, radius: 0.8, delay: 0.5 } },
  '属性晶核-高能': { slow: { pct: 0.4, time: 1.2 } },
  // N10：三件全用现成键，没加机制（键集不变）
  //   回响 = splash.delay 的单点用法：不写 radius、targets 1 → 0.25s 后只补原目标
  //   守夜灯 = slow 的 attach 用法（35% / 2s；与捕网按 pct 取强）
  //   哨戒 = charge.range + haste.mul 的互相抵消（射程 +1.2 格，装填 ×1.15）
  回响: { splash: { targets: 1, delay: 0.25, ratio: 0.5 } },
  守夜灯: { slow: { pct: 0.35, time: 2.0 } },
  哨戒: { charge: { range: 1.2 }, haste: { mul: 1.15 }, targeting: 'far' },  // Terry：远程就是远的——先打离塔最远的
  // 配件种群 A 批（1★ 打底）：粗绳一扣两发（整轮装填 +15%）；磨石是低配散热（×0.94）。
  // 配件种群 B 批（2★ 结构）：铁蒺藜只穿一个不衰减。
  铁蒺藜: { pierce: { count: 1 } },
  // 2026-11-13 Terry：「不要整一些一点花活都没有的配件」。以下四件原先只有结构、零效果，补上各自的定位。
  木架: { charge: { range: 0.5 }, haste: { mul: 1.10 } },   // 架得高：射程 +0.5，代价是装填慢 10%
  投石机: { charge: { delay: 0.4 }, knock: { distance: 0.3 } },  // 抛石出手慢，砸中把目标推回 0.3 格
  碎石弹: { splash: { targets: 2 } },                        // 石片崩开，命中波及 2 个（1★ 唯一的范围件）
  三脚支架: { charge: { range: 0.3 } },                      // 三条腿架得稳：射程 +0.3（原先只是"多加一个口"）
  // 训练三件保持零加成：它是「塔本身照常开火」的保底基线，手感基准和一堆测试都建在它上面。
  // 配件种群 C 批（3★ 基座）：双联弓臂两发连射；铆钉喷筒三发但射程 −0.6；
  // 棱镜座是能量链入门根（射程 +0.8）；弹簧夹只加速装填（×0.88）。
  双联弓臂: { burst: { n: 2, reload: 0.2 } },
  铆钉喷筒: { burst: { n: 3, reload: 0.35 }, charge: { range: -0.6 } },
  棱镜座: { charge: { range: 0.8 } },
  弹簧夹: { haste: { mul: 0.78 } },
  // 配件种群 D 批（4★ 补强）：裂空弓 = 两发连射 + 穿透两个（不衰减）；导轨座是纯平台，不上这张表。
  裂空弓: { pierce: { count: 2 }, burst: { n: 2, reload: 0.3 } },
  // T9.12：目标选择 / 开火条件（开关型机制，不是数值档；先做机制，段位等机制落地再写）
  偏转镜: { targeting: 'near' },
  重瞄锤: { targeting: 'hp' },        // Terry：优先攻击血量最高的目标
  残血处决者: { targeting: 'low' },   // Terry：优先击打低血量目标
  '看守者-低智能': { targeting: 'anchor' }, // Terry：优先攻击"离序锚直线最近"的（区别于默认的沿路径剩余）
  处决尺: { targeting: 'low' },
  守门闩: { fireWhen: 'close' },
  // T11α-b：资源塔四件基础配件。全是 `mine` 键上的四个修饰，不碰弹道。
  钻头: { mine: { intervalMul: 0.8 } },
  矿斗: { mine: { yieldAdd: 1 } },
  分选盘: { mine: { rareChance: 0.55 } },
  矿灯: { mine: { bonusChance: 0.25 } },
}

const numberFields = {
  pierce: ['count','falloff','lastFalloff'], splash: ['targets','radius','ratio','delay'], chain: ['count','radius','falloff'],
  slow: ['pct','time','radius'], multishot: ['n','spread','spacing','ratio'], burst: ['n','spacing','reload'],
  reflect: ['ratio'], charge: ['range','delay','hold'], mark: ['time','bonus','radius'], knock: ['distance','radius'],
  haste: ['mul'], split: ['n','spread','ratio'], mine: ['intervalMul','yieldAdd','rareChance','bonusChance'],
}
const switchValues = {targeting:['near','far','hp','low','anchor'],fireWhen:['close']}
function mechanismError(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '战斗参数要用对象填写'
  for (const [key, row] of Object.entries(value)) {
    if (Object.hasOwn(switchValues, key) && switchValues[key].includes(row)) continue
    if (!Object.hasOwn(numberFields, key) || !row || typeof row !== 'object' || Array.isArray(row)) return `未知或写错的机制：${key}`
    for (const [field, v] of Object.entries(row)) {
      if (!numberFields[key].includes(field) || typeof v !== 'number' || !Number.isFinite(v)) return `参数 ${key}.${field} 不认识或不是有限数字`
      if (v < 0 && !(key === 'charge' && field === 'range')) return `参数 ${key}.${field} 不能是负数`
      if (['n','count','targets','yieldAdd'].includes(field) && !Number.isSafeInteger(v)) return `参数 ${key}.${field} 需要整数`
      if (['falloff','lastFalloff','pct','rareChance','bonusChance'].includes(field) && v > 1 || key === 'split' && field === 'ratio' && v > 1) return `比例 ${key}.${field} 应在 0 到 1 之间`
    }
  }
  return ''
}

function effectiveMechanisms(part) {
  const key = partBehaviorKey(part)
  const defaults = Object.hasOwn(MECH6_BY_NAME, key) ? MECH6_BY_NAME[key] : {}
  if (!part.mech6 || mechanismError(part.mech6)) return defaults
  const result = {...defaults}
  for (const [k, v] of Object.entries(part.mech6)) {
    result[k] = typeof v === 'object' ? {...result[k], ...v} : v
  }
  return result
}

globalThis[Symbol.for('cunxu.partEffects6')] = Object.freeze({
  MECH6_BY_NAME, numberFields, switchValues, mechanismError, effectiveMechanisms
})
})()
