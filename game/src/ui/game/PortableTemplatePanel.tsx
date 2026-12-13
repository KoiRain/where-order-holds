import './tool-optics.css'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { decodeTemplate, encodeTemplate, occupiedSlots, templateIdAt, type PortableTemplate, type TemplateFormat, type TemplateSnapshot } from '../../core/portableTemplate'
import { PART_RESOURCES, RESOURCE_LABELS, addCost6, partCost6, zeroPartCost, type PartCost } from '../../core/partStock6'
import type { FillPlan, TemplatePreview } from '../../core/portableFit'
import { starOf, type PartTable } from '../../core/part6'
import type { Template6 } from '../../core/types'
import { loadTemplateLibrary, mergeTemplates, updateTemplateLibrary, type LibraryTemplate } from '../../save/portableTemplates'
import { layout6 } from './layout6'

interface Props {
  table: PartTable
  current(name: string, old?: Template6): TemplateSnapshot
  old: Template6[]
  preview(template: PortableTemplate, batch: boolean): TemplatePreview
  apply(template: PortableTemplate, batch: boolean, approved: TemplatePreview): {ok: boolean; reason: string}
  fill?: FillPlan
  control(action: 'pause' | 'resume' | 'cancel'): void
  saving: boolean
  onClose(): void
}
const formats: TemplateFormat[] = ['CX2', 'CX1', 'CX3']
const roots = [['p','平台'], ['w','动力'], ['c','载体']]
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)
const costText = (cost: PartCost | null) => cost ? PART_RESOURCES.map(k => `${RESOURCE_LABELS[k]} ${cost[k]}`).join(' / ') : '无法核算'

export const TemplateTreeGraphic = memo(function TemplateTreeGraphic({entry,table}: {entry: PortableTemplate; table: PartTable}) {
  const s = entry.snapshot
  const layout = layout6(s.asm,table,s.level,false,s.tower)
  const parts = new Map(table.parts.map(p=>[p.id,p]))
  const idAt = (path:string) => templateIdAt(s.asm,path)
  const colorAt = (path:string) => {
    const id=idAt(path), part=id ? parts.get(id) : null
    const star=part ? starOf(part) : 1
    return `var(--star-${star}${star > 3 ? "-line" : ""},var(--order))`
  }
  const nameAt = (path:string) => {
    const id=idAt(path)
    return id ? s.parts[id]?.name ?? id : '空口'
  }
  const points = [...layout.nodes,...layout.attach]
  const bounds = points.reduce((b,p)=>({left:Math.min(b.left,p.x-54),right:Math.max(b.right,p.x+54),top:Math.min(b.top,p.y-44),bottom:Math.max(b.bottom,p.y+44)}),{left:-54,right:54,top:-44,bottom:44})
  return <svg className="cx-tree-graphic" viewBox={`${bounds.left} ${bounds.top} ${bounds.right-bounds.left} ${bounds.bottom-bounds.top}`} role="img" aria-label={`${s.name}的装配树预览`}>
    <g>
      {layout.links.map(link=>{
        const to=layout.nodes.find(n=>n.id===link.to)?.path ?? ''
        return <line key={`${link.from}-${link.to}`} x1={link.x1} y1={link.y1} x2={link.x2} y2={link.y2} stroke={colorAt(to)} />
      })}
      <rect x={-34} y={-34} width={68} height={68} className="cx-tree-core" />
      <text x={0} y={4} textAnchor="middle" className="cx-tree-core-label">{s.tower === 'ore' ? '资源塔' : '弹射塔'}</text>
      {layout.nodes.filter(n=>n.kind!=='tower').map(node=>{
        const size=node.depth===1?68:node.depth===2?52:40
        const name=nameAt(node.path)
        return <g key={node.path}>
          <title>{`${node.path} · ${name}`}</title>
          <rect x={node.x-size/2} y={node.y-size/2} width={size} height={size} stroke={colorAt(node.path)} className={idAt(node.path)?'cx-tree-filled':'cx-tree-empty'} />
          <text x={node.x} y={node.y+4} textAnchor="middle" className="cx-tree-node-label" fontSize={node.depth===1?12:10}>{name.length>6?`${name.slice(0,5)}…`:name}</text>
        </g>
      })}
      {layout.attach.map(slot=>{
        const id=s.asm.slots[slot.host]?.[slot.index]
        const name=id ? s.parts[id]?.name ?? id : '附'
        const color=id ? colorAt(`${slot.host}#${slot.index}`) : 'var(--line)'
        return <g key={slot.slot.path}>
          <title>{`${slot.host} · 附槽 ${slot.index+1} · ${name}`}</title>
          <rect x={slot.x-17} y={slot.y-17} width={34} height={34} stroke={color} className={id?'cx-tree-filled':'cx-tree-empty'} />
          <text x={slot.x} y={slot.y+4} textAnchor="middle" className="cx-tree-node-label" fontSize={9}>{name.length>4?`${name.slice(0,3)}…`:name}</text>
        </g>
      })}
    </g>
  </svg>
})

function TreePreview({entry,table}: {entry: PortableTemplate; table: PartTable}) {
  const s = entry.snapshot
  const current = new Map(table.parts.map(p => [p.id,p]))
  const nodes = new Map(s.nodes.map(n => [n.path,n]))
  const branches = new Map<string,string[]>()
  for (const path of Object.keys(s.asm.tree)) {
    const parent = path.slice(0,path.lastIndexOf('/'))
    branches.set(parent,[...(branches.get(parent) ?? []),path])
  }
  const counts = new Map<string,number>()
  for (const [,id] of occupiedSlots(s.asm)) counts.set(id,(counts.get(id) ?? 0)+1)
  if (s.asm.baseId) counts.set(s.asm.baseId,(counts.get(s.asm.baseId) ?? 0)+1)
  const cost = zeroPartCost()
  let known = !s.asm.baseId && !Object.values(s.extensions).some(e => e.affectsFit)
  for (const [id,n] of counts) {
    const p = current.get(id)
    if (p) addCost6(cost,partCost6(p),n)
    else known = false
  }
  const describe = (id: string | null, historical = false) => id ? `${s.parts[id]?.name ?? id}${historical || !current.has(id) ? '（历史件）' : ''}` : '空'
  const fitted = (path: string): boolean => {
    if (!path.includes('/') && !path.includes('#')) return true
    const i = Math.max(path.lastIndexOf('/'),path.lastIndexOf('#'))
    const parent = nodes.get(path.slice(0,i))
    const part = parent && current.get(parent.part)
    const pos = parent?.path.includes('/') ? 'body' : 'base'
    return !!part && Number(path.slice(i+1)) < (path.includes('#') ? part.attachBy[pos] ?? 0 : part.portsBy[pos] ?? 0) && fitted(parent!.path)
  }
  const node = (path: string, title: string) => {
    const n = nodes.get(path), children = branches.get(path) ?? []
    const saved = s.asm.slots[path] ?? []
    // Show implicit empty positions too, without allocating a list from untrusted counts.
    const emptyPorts = Math.max(0,(n?.ports ?? 0)-children.length)
    const emptyAttachments = Math.max(0,(n?.attachments ?? 0)-saved.length)
    return <li key={path}><span title={path}>{title} · {describe(templateIdAt(s.asm,path), !fitted(path))}</span>
      {children.length || saved.length || emptyPorts || emptyAttachments ? <ul>
        {children.sort().map(p => node(p,`口 ${p.slice(p.lastIndexOf('/')+1)}`))}
        {saved.map((id,i) => <li key={i}>附槽 {i} · {describe(id || null,!fitted(`${path}#${i}`))}</li>)}
        {emptyPorts ? <li>{emptyPorts} 个空分支口</li> : null}
        {emptyAttachments ? <li>{emptyAttachments} 个空附槽</li> : null}
      </ul> : null}</li>
  }
  return <details className="cx-tree"><summary>槽位明细 · {s.name} · {entry.format} · {s.tower === 'bolt' ? '弹射塔' : '资源塔'} Lv{s.level}</summary>
    <small>来源配件目录 {s.catalog}</small>
    <ul>{roots.map(([path,title])=>node(path,title))}{s.asm.baseId ? <li>旧单根 · {describe(s.asm.baseId,true)}</li> : null}
      {[...branches].filter(([path]) => !nodes.has(path) && !['p','w','c'].includes(path)).flatMap(([,children]) => children.map(p => node(p,`${p} · 原父件不在树上`)))}
      {Object.entries(s.asm.slots).filter(([path]) => !nodes.has(path) && !['p','w','c'].includes(path) && !Object.hasOwn(s.asm.tree,path)).map(([path,ids])=><li key={path}>{path} · 历史附槽<ul>{ids.map((id,i)=><li key={i}>附槽 {i} · {describe(id || null,true)}</li>)}</ul></li>)}
    </ul>
    <p>{[...counts].map(([id,n])=>`${describe(id)} × ${n}`).join('、') || '没有配件'}</p>
    <p>整套参考需求：{costText(known ? cost : null)}<br/><small>按现行购入价估算，不计手头库存或塔上的件；不会自动升级或解锁。</small></p>
    {Object.entries(s.extensions).map(([k,v])=><details key={k}><summary>{k} · {v.affectsFit ? '未知装配扩展，只能收存和导出' : '历史扩展'}</summary><pre>{JSON.stringify(v.data,null,2)}</pre></details>)}
  </details>
}

function downloadJSON(entries: PortableTemplate[], single: boolean) {
  const bundle = (e: PortableTemplate) => ({format:e.format, revision:1, source:{catalog:e.snapshot.catalog}, snapshot:e.snapshot, ...(e.original ? {original:e.original} : {})})
  const data = single ? bundle(entries[0]!) : {format:'CX-library',revision:1,entries:entries.map(bundle)}
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json;charset=utf-8'}))
  const a = document.createElement('a')
  a.href = url
  a.download = single ? `${entries[0]!.snapshot.name.replace(/[\\/:*?"<>|]/g,'_')}.json` : '存序无终-模板库.json'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function PortableTemplatePanel({table,current,old,preview,apply,fill,control,saving,onClose}: Props) {
  const [entries,setEntries] = useState<LibraryTemplate[]>([])
  const [selected,setSelected] = useState('')
  const [name,setName] = useState('')
  const [paste,setPaste] = useState('')
  const [output,setOutput] = useState('')
  const [format,setFormat] = useState<TemplateFormat>('CX2')
  const [imports,setImports] = useState<PortableTemplate[] | null>(null)
  const [batch,setBatch] = useState(false)
  const [remove,setRemove] = useState<'one' | 'all' | null>(null)
  const [status,setStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLSelectElement>(null)
  const selectedEntry = entries.find(e=>e.id === selected) ?? entries[0]
  const previewRef = useRef(preview)
  previewRef.current = preview
  const [refresh, setRefresh] = useState(0)
  const [plan,setPlan] = useState<TemplatePreview | null>(null)
  useLayoutEffect(()=>{setPlan(selectedEntry ? previewRef.current(selectedEntry,batch) : null)},[selectedEntry,batch,refresh])
  useEffect(() => {
    const reload = () => { try { setEntries(loadTemplateLibrary()) } catch(e) {setStatus(errorText(e))} }
    reload()
    window.addEventListener('storage',reload)
    return () => window.removeEventListener('storage',reload)
  },[])
  const action = async (fn:()=>void | Promise<void>) => {
    setBusy(true)
    try { await fn() } catch(e) { setStatus(errorText(e)) } finally { setBusy(false) }
  }
  const add = (added: PortableTemplate[]) => {
    let count = 0
    const merged = updateTemplateLibrary(before => {
      const next = mergeTemplates(before,added)
      count = next.length-before.length
      return next
    })
    setEntries(merged)
    if (count) {setSelected(merged.at(-1)!.id);setBatch(false)}
    setStatus(count ? `已加入本机模板库：${count} 条。换浏览器或文件路径前请导出。` : '相同模板已在本机库中')
  }
  const save = (t?: Template6) => action(async () => {
    const snapshot = current(t?.name ?? name,t)
    const original = await encodeTemplate(snapshot,format)
    try { add([{format,snapshot,original}]) }
    catch(e) {setOutput(original); throw new Error(`没能写入本机库：${errorText(e)}。模板码已列在下方，可手动备份。`) }
    setName('')
  })
  const share = (list: PortableTemplate[], whole: boolean) => action(async () => {
    const text = (await Promise.all(list.map(e=>{
      const target = whole ? e.format : format
      return target === e.format && e.original && !e.renamed ? e.original : encodeTemplate(e.snapshot,target)
    }))).join('\n')
    setOutput(text)
    try { await navigator.clipboard.writeText(text); setStatus('已复制；本机模板库没有改动') }
    catch { setStatus('剪贴板不可用，请手动复制下方文本') }
  })
  const read = () => action(async () => {
    const lines = paste.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
    if (!lines.length) throw new Error('先粘贴一条模板码，或一行一码的整库文本')
    const decoded = []
    for (const line of lines) decoded.push(await decodeTemplate(line))
    setImports(decoded)
    setStatus('只读预览；尚未写入模板库')
  })
  const changeSelection = (id: string) => {
    setSelected(id)
    if (!id || entries.find(entry => entry.id === id)?.format === 'CX3') setBatch(false)
    setStatus('')
    setRemove(null)
  }
  const applySelected = () => {
    if (busy || !selectedEntry || !plan || plan.error) return
    const r=apply(selectedEntry,batch,plan)
    setStatus(r.ok ? selectedEntry.format === 'CX3' ? '已启用自动补齐' : '已套用模板' : r.reason)
    if (r.ok) onClose()
    else setRefresh(n=>n+1)
  }
  useLayoutEffect(()=>{
    const el = dialog.current!
    el.showModal()
    if (saving) el.querySelector<HTMLInputElement>('[aria-label="模板名称"]')?.focus()
    else list.current?.focus()
    return ()=>el.close()
  },[saving])
  return <dialog ref={dialog} className="cx-apply-dialog cx-panel" data-cx-library data-tool="library" aria-label="套用模板"
    onCancel={e=>{e.preventDefault();onClose()}}
    onKeyDown={e=>{
      e.stopPropagation()
      if(e.nativeEvent.isComposing) return
      if(e.key==='Escape'){e.preventDefault();onClose()}
      const target = e.target as HTMLElement
      if (target === list.current && e.key === 'Enter') {
        e.preventDefault()
        if (!e.repeat) applySelected()
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey || !target.closest('.cx-picker, .cx-apply-actions')) return
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat && selectedEntry && selectedEntry.format !== 'CX3') setBatch(current => !current)
        return
      }
      if (e.code === 'KeyW' || e.code === 'KeyS') {
        e.preventDefault()
        const index = entries.findIndex(entry => entry.id === selectedEntry?.id)
        const next = Math.max(0, Math.min(entries.length - 1, index + (e.code === 'KeyW' ? -1 : 1)))
        if (!entries[next]) return
        if (next !== index) changeSelection(entries[next].id)
        list.current?.focus()
        list.current?.options[next]?.scrollIntoView({ block: 'nearest' })
      }
    }}>
        <header className="cx-apply-head"><strong>套用模板</strong><small className="tool-library-count">本机库 · {entries.length} 条</small><button type="button" aria-label="关闭" onClick={onClose}>×</button></header>
        <div className="cx-scroll"><div className="cx-picker"><label className="cx-template-choice">选择模板 <select ref={list} size={Math.min(8,Math.max(2,entries.length))} aria-label="选择模板" value={selectedEntry?.id ?? ''} onChange={e=>changeSelection(e.target.value)}>
          {!entries.length && <option value="">暂无模板</option>}
          {entries.map(e=><option value={e.id} key={e.id}>{e.snapshot.name} · {e.format}</option>)}
        </select></label>
        {selectedEntry && plan ? <>
          <section className="cx-apply-preview">
            <div className="cx-graphic-wrap"><TemplateTreeGraphic entry={selectedEntry} table={table}/></div>
            <div className="cx-plan">
              <strong>{selectedEntry.snapshot.name}</strong>
              <span>{selectedEntry.snapshot.tower==='bolt'?'弹射塔':'资源塔'} · Lv{selectedEntry.snapshot.level} · {selectedEntry.format}</span>
              <span>目标：{plan.targets.join('、') || '无'}</span>
              <span>费用：{costText(plan.cost)}</span>
              {selectedEntry.format==='CX3' && !plan.error ? <span>待补：{plan.pendingParts?.map(({id,count})=>`${selectedEntry.snapshot.parts[id]?.name ?? id} × ${count}`).join('、') || '无'} · {costText(plan.pendingCost ?? null)}</span> : null}
              {plan.changes.length ? <span>变更：{plan.changes.length} 个槽位</span> : <span>装配无需改动</span>}
              {plan.error ? <span className="cx-plan-error" role="alert">{plan.error} <button onClick={()=>setRefresh(n=>n+1)}>重新检查</button></span> : null}
              {plan.changes.length > 0 && <details><summary>查看槽位变更</summary>{plan.changes.map(c=><div key={c.tower+':'+c.path}>塔 {c.tower} · {c.path}：{table.parts.find(p=>p.id===c.from)?.name ?? c.from ?? '空'} → {c.to ? selectedEntry.snapshot.parts[c.to]?.name ?? c.to : '空'}</div>)}</details>}
              {plan.waiting.map((reason,i)=><small key={i}>{reason}</small>)}
              {selectedEntry.format==='CX3' && <small>条件满足时自动扣费，不升级或解锁。{fill?.steps.length ? '会替换本塔已有补齐计划。' : ''}</small>}
            </div>
          {selectedEntry.format!=='CX3' ? <label className="cx-batch-toggle"><input type="checkbox" checked={batch} onChange={e=>setBatch(e.target.checked)}/> 同类塔批量套用</label> : null}
          </section>
        </> : <div className="cx-empty">{entries.length?'选择模板以预览装配树':'本机模板库为空'}</div>}
    </div>
    <details className="cx-manager" open={saving || undefined}><summary>保存、导入与管理模板</summary>
    <label>模板码格式 <select aria-label="模板码格式" value={format} onChange={e=>setFormat(e.target.value as TemplateFormat)}>
      {formats.map(f=><option key={f}>{f}</option>)}
    </select></label>
    <div className="cx-actions"><input className="lo4-input" aria-label="模板名称" placeholder="给当前升级树起名" value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing && !e.repeat && !busy && name.trim()) void save()}}/>
      <button disabled={busy || !name.trim()} onClick={()=>void save()}>存当前升级树</button></div>
    {old.length ? <details><summary>本局旧整树模板</summary>{old.map(t=><div key={t.id}>{t.name} <button disabled={busy} onClick={()=>void save(t)}>另存到本机库</button></div>)}</details> : null}
    {selectedEntry ? <>
      <TreePreview entry={selectedEntry} table={table}/>
      <div className="cx-actions">
        <button disabled={busy} onClick={()=>void share([selectedEntry],false)}>复制模板码</button>
        <button onClick={()=>{downloadJSON([selectedEntry],true);setStatus('已生成 JSON，请到下载列表确认')}}>单条 JSON</button>
        <button data-destructive onClick={()=>setRemove('one')}>删除这条</button>
      </div>
      <details><summary>改名</summary><form className="cx-actions" onSubmit={e=>{
        e.preventDefault()
        const renamed = String(new FormData(e.currentTarget).get('name') ?? '').trim()
        if (!renamed) return
        void action(async ()=>{
          const snapshot = {...selectedEntry.snapshot,name:renamed}
          await encodeTemplate(snapshot,selectedEntry.format)
          setEntries(updateTemplateLibrary(list=>list.map(x=>x.id===selectedEntry.id ? {...x,snapshot,renamed:true} : x)))
          setStatus('本机库已读回新名字')
        })
      }}><input className="lo4-input" name="name" aria-label="新名字" key={selectedEntry.id} defaultValue={selectedEntry.snapshot.name}/><button disabled={busy}>确认改名</button></form></details>
    </> : null}
    {fill ? <section className="cx-preview">
      <p>CX3 · {fill.template.snapshot.name} · {fill.paused ? '已暂停' : fill.steps.length ? `待补 ${fill.steps.length} 项` : '没有待补项'}</p>
      {[...fill.waiting,...fill.impossible].map((s,i)=><div key={i}>{s}</div>)}
      <div className="cx-actions"><button disabled={!fill.steps.length} onClick={()=>control(fill.paused?'resume':'pause')}>{fill.paused?'继续补齐':'暂停补齐'}</button><button onClick={()=>control('cancel')}>取消计划</button></div>
    </section> : null}
    <textarea className="lo4-input" rows={3} aria-label="粘贴模板码" value={paste} onChange={e=>{setPaste(e.target.value);setImports(null)}}/>
    <div className="cx-actions"><button disabled={busy} onClick={()=>void read()}>预览导入</button><button disabled={busy || !entries.length} onClick={()=>void share(entries,true)}>复制整库文本</button><button disabled={!entries.length} onClick={()=>{downloadJSON(entries,false);setStatus('已生成 JSON，请到下载列表确认')}}>整库 JSON</button><button disabled={!entries.length} data-destructive onClick={()=>setRemove('all')}>清空模板库</button></div>
    {imports ? <section className="cx-preview">{imports.map((e,i)=><div key={i}><TemplateTreeGraphic entry={e} table={table}/><TreePreview entry={e} table={table}/></div>)}
      <div className="cx-actions"><button disabled={busy} onClick={()=>void action(()=>{add(imports);setImports(null);setPaste('')})}>确认导入</button><button onClick={()=>{setImports(null);setStatus('已取消导入')}}>取消导入</button></div>
    </section> : null}
    {remove ? <section className="cx-preview" data-tool-alert><p>{remove === 'all' ? '清空本机模板库？不会改动关卡进度。' : `删除「${selectedEntry?.snapshot.name ?? ''}」？`}</p><div className="cx-actions"><button data-destructive onClick={()=>void action(()=>{setEntries(updateTemplateLibrary(list=>remove==='all'?[]:list.filter(e=>e.id!==selectedEntry?.id)));setStatus('已从本机库移除');changeSelection('')})}>确认删除</button><button onClick={()=>setRemove(null)}>保留</button></div></section> : null}
    {output ? <textarea className="lo4-input" rows={3} aria-label="导出的模板码" readOnly value={output} onFocus={e=>e.currentTarget.select()}/> : null}
    </details></div>
    <footer className="cx-apply-actions"><span role="status">{status || 'W / S 或 ↑ / ↓ 选择 · 空格切换批量 · Enter 套用 · Esc 返回'}</span>
      <button className="cx-apply-button" disabled={busy || !plan || !!plan.error} onClick={applySelected}>{selectedEntry?.format==='CX3'?'启用自动补齐':batch?'套用到同类塔':'套用到当前塔'}</button>
    </footer>
  </dialog>
}
