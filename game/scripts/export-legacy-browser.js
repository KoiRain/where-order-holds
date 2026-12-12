// 在原版游戏页面的开发者工具控制台运行，导出该页面可见的旧版浏览器存档。
(() => {
  const archive = { version: 1, game: {}, profile: {}, tester: {} }
  const personal = new Set([
    'cunxu.save', 'xujie.save.t1', 'cunxu.templates.v1', 'cunxu.spawn.panel',
    'cunxu.spawn.prefs', 'cunxu.spawn.min.v1', 'cunxu.tunables.panel.v1',
    'cunxu.tunables.prefs.v1', 'cunxu.tunables.min.v1',
  ])
  const game = /^(?:cunxu\.(?:levels\.v1|tunables\.v1|balance\.v1)|(?:cunxu\.(?:map|spawn|schedule\.v1)|xujie\.map)\.[a-z0-9-]+)$/i
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    const scope = personal.has(key) ? 'profile' : game.test(key) ? 'game' : null
    if (!scope) continue
    const text = localStorage.getItem(key)
    try { archive[scope][key] = JSON.parse(text) } catch { archive[scope][key] = text }
  }
  const count = Object.keys(archive.game).length + Object.keys(archive.profile).length
  if (!count) { alert('此页面没有读取到旧存档。请用原浏览器打开原来的游戏文件路径后重试。'); return }
  const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = '存序无终-旧版迁移.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
})()
