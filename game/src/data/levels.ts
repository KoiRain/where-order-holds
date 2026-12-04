import type { DifficultyDef, LevelBook } from '../core/types'

const book: LevelBook = {
  version: 'T5',
  sectors: [
    {
      id: 'sector-0',
      name: '第零扇区',
      title: '训练场',
      locked: false,
      levels: [
        {
          id: '0-1',
          code: '0-1',
          name: '守序',
          subtitle: '',
          region: 'marsh-edge',
          enemies: ['mote', 'clot'],
          boss: false,
          // T10.2：一天四段 —— 潮前 → 涨潮 → 满潮 → 退潮。
          // 潮前 20 秒不刷怪（给玩家调整）；退潮 20 秒不再出新怪，场上熵体沿原路退出。
          // 旧两段关卡（只有 涨潮/满潮）也会在 createGame 里自动补齐成这张四段表。
          days: 1,
          // T11α：0-1 的样板矿格（都在普通地块上，不碰路面）
          // 4 格矿产 + 2 格矿脉，给资源塔那单当试验田。
          extraTiles: [
            { x: 7, y: 2, tile: 7 },
            { x: 7, y: 3, tile: 7 },
            { x: 7, y: 4, tile: 7 },
            { x: 7, y: 5, tile: 7 },
            { x: 21, y: 4, tile: 8 },
            { x: 2, y: 12, tile: 8 },
          ],
          tide: {
            total: 150,
            phases: [
              { name: '潮前', to: 20 },
              { name: '涨潮', to: 65 },
              { name: '满潮', to: 130 },
              { name: '退潮', to: 150 },
            ],
          },
          spawn: [
            {
              label: '第 1 波 · 涨潮',
              name: '涨潮',
              at: 0,
              groups: [
                { enemy: 'mote', count: 6, mode: 'burst', spread: 1.4, interval: 2.2, delay: 3 },
                { enemy: 'mote', count: 12, mode: 'burst', spread: 1.5, gap: 14, interval: 2.2, delay: 7 },
              ],
            },
            {
              label: '第 2 波 · 满潮',
              name: '满潮',
              at: 45,
              speedMul: 1.08,
              groups: [
                { enemy: 'mote', count: 72, mode: 'burst', spread: 1.7, gap: 6.2, interval: 0.8, delay: 0 },
                { enemy: 'clot', count: 9, mode: 'burst', spread: 1.4, interval: 6, delay: 4 },
              ],
            },
            {
              // 最后一波：满潮末涌来，随即被序锚的吐息一并收走
              label: '第 3 波 · 终潮',
              name: '终潮',
              at: 110,
              speedMul: 1.15,
              groups: [
                { enemy: 'mote', count: 44, mode: 'burst', spread: 1.7, gap: 6, interval: 0.8, delay: 0 },
                { enemy: 'clot', count: 7, mode: 'burst', spread: 1.4, interval: 5, delay: 2 },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'sector-1',
      name: '第一扇区',
      title: '泥沼',
      locked: true,
      levels: [],
    },
    {
      id: 'sector-2',
      name: '第二扇区',
      title: '雪岭',
      locked: true,
      levels: [],
    },
  ],
}

export const LEVEL_BOOK = book

const difficulties: DifficultyDef[] = [
  {
    id: 'steadfast',
    name: '稳固',
    desc: '这片地区的序还很结实',
    enemyHp: 0.85,
    enemyCount: 0.85,
    energyPct: 0.2,
    bountyPct: 0,
  },
  {
    id: 'balanced',
    name: '均势',
    desc: '序与熵势均力敌',
    enemyHp: 1,
    enemyCount: 1,
    energyPct: 0,
    bountyPct: 0,
  },
  {
    id: 'shifting',
    name: '失衡',
    desc: '熵已占上风，序在勉强维持',
    enemyHp: 1.2,
    enemyCount: 1.15,
    energyPct: -0.15,
    bountyPct: 0,
  },
  {
    id: 'collapsing',
    name: '濒溃',
    desc: '再退一步就是均寂',
    enemyHp: 1.45,
    enemyCount: 1.3,
    energyPct: -0.3,
    bountyPct: -0.2,
  },
]

export const DIFFICULTIES = difficulties
