import raw from './parts6.json'
import type { PartTable } from '../core/part6'

/**
 * T9.6 配件表（39 件，version 11；批 1/批 2 已并，批 3 待并）。
 *
 * 单独收成模块，是为了让 core/sim.ts 也能按装配算弹道形态（54 号 V1），
 * 不必从界面层反向 import。JSON 仍是唯一数据源，构造台改完跑同步脚本即可。
 */
export const PARTS6 = raw as unknown as PartTable
