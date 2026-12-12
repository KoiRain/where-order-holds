import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT_KEYS, DEFAULT_TOWER_LEVEL, requiredPartLevel, techRoleError, rootChannel, partProfile, placeInAssembly, assemblyIssues, previewPlacement } from '../src/core/partRules6.mjs'

export function auditPartFit(parts, level) {
  const map = new Map(parts.map(part => [part.id, part]))
  const witnesses = new Map(), byRole = new Map()
  let tried=0, passed=0
  for (const tower of ['bolt','ore']) {
    const options={level,tower}, blank={roots:{platform:null,power:null,carrier:null},tree:{},slots:{},baseId:null}
    const ids = path => parts.filter(p=>p.pos?.includes('base') && (p.axes?.includes(ROOT_KEYS[path]) || path==='w' && partProfile(p).axisPower)).map(p=>p.id)
    const apply = (asm,path,id) => {
      ++tried
      const r=placeInAssembly(asm,map,path,id,options)
      if (r.errors.length) return
      ++passed
      const issue=assemblyIssues(r.asm,map,options)[0]
      if(issue) throw Error(JSON.stringify({tower,level,path,id,issue}))
      return r.asm
    }
    const record = (asm,path,id) => {
      const role=path.includes('#')?'附槽':path.includes('/')?'开口':path
      const example={tower,path,roots:asm.roots,tree:asm.tree,slots:asm.slots}
      if(!witnesses.has(id)) witnesses.set(id,example)
      if(!byRole.has(id)) byRole.set(id,{})
      byRole.get(id)[role] ??= example
    }
    const explore = (asm, root, id, visited) => {
      const stack=[[asm,root,id,false]]
      while(stack.length){
        const [a,path,hostId,shapedUpstream]=stack.pop()
        const host=map.get(hostId), depth=path.split('/').length, role=depth===1?'base':'body'
        // In the uncapped scan, revisiting the same host on the same branch
        // and channel cannot expose any new openings or attachment types.
        const shaped = shapedUpstream || !!partProfile(host).shape
        const key=JSON.stringify([path[0],level===Infinity ? role : depth,hostId,rootChannel(a,map),shaped])
        if(visited.has(key)) continue
        visited.add(key)
        if(host.attachBy?.[role]) for(const p of parts) if(p.pos?.includes('attach')){
          const q=path+'#0', b=apply(a,q,p.id)
          if(b) record(b,q,p.id)
        }
        if(depth<level && host.portsBy?.[role]) for(const p of parts) if(p.pos?.includes('body')){
          const q=path+'/0', b=apply(a,q,p.id)
          if(b){record(b,q,p.id);stack.push([b,q,p.id,shaped])}
        }
      }
    }
    const visited=new Set()
    for(const pid of ids('p')){
      const p=apply(blank,'p',pid)
      if(p){record(p,'p',pid);explore(p,'p',pid,visited)}
    }
    for(const wid of ids('w')){
      const w=apply(blank,'w',wid)
      if(!w) continue
      for(const cid of ids('c')){
        const a=apply(w,'c',cid)
        if(!a) continue
        record(a,'w',wid); record(a,'c',cid)
        explore(a,'w',wid,visited); explore(a,'c',cid,visited)
      }
    }
  }
  return {count:witnesses.size,tried,passed,eligibleMissing:parts.filter(p=>!witnesses.has(p.id)).map(p=>p.name),examples:Object.fromEntries(byRole)}
}

export function catalogFitLevel(parts) {
  return parts.reduce((level, part) => Math.max(level, requiredPartLevel(part, 'c')), DEFAULT_TOWER_LEVEL)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parts } = JSON.parse(readFileSync(new URL('../src/data/parts6.json', import.meta.url), 'utf8'))
  const formal = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url), 'utf8'))
  const saved = formal.data['cunxu.parts.v1'] ?? []
  const authored = typeof saved === 'string' ? JSON.parse(saved) : saved
  const effectiveById = new Map(parts.map(part => [part.id, part]))
  for (const part of authored) effectiveById.set(part.id, part)
  const effective = [...effectiveById.values()]
  const level = catalogFitLevel(effective)
  for (const part of parts) {
    const why = techRoleError(part)
    if (why) throw new Error(`${part.name}：${why}`)
  }
  const levels = new Set([DEFAULT_TOWER_LEVEL, level])
  const catalog = Object.fromEntries([...levels].map(n => [n, auditPartFit(parts, n)]))
  const official = Object.fromEntries([...levels].map(n => [n, auditPartFit(effective, n)]))
  if (official[level].eligibleMissing.length) {
    throw new Error('正式数据中没有合法构型的配件：' + official[level].eligibleMissing.join('、'))
  }
  const map = new Map(parts.map(part => [part.id, part]))
  const ext={...map.get('pmw7ilkbqbgp'),id:'audit-sample-ext',name:'临时点火芯',fit6:{kind:'attachment',attach:'powder'}}
  const newMap=new Map(map); newMap.set(ext.id,ext)
  const a={roots:{platform:'pmw7iglaf0iv',power:'pmw7k46wzdb8',carrier:'pv2-08'},tree:{},slots:{},baseId:null}
  const probe=previewPlacement(a,newMap,'c#0',ext.id,{level:4,tower:'bolt'})
  if(probe.errors.length || probe.asm.slots.c[0]!==ext.id) throw Error('声明字段的新增附槽件无法融入')
  console.log(JSON.stringify({catalog, official}, null, 2))
}
