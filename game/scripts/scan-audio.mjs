// 扫描 public/audio/，把**真实存在**的曲目写进 src/audio/audio-files.ts。
//
// 为什么要生成：`file://` 下 fetch/XHR 被 CORS 拦死，运行时没法"问一下有没有这个文件"，
// 只能挂个 <audio src> 去试 —— 试不到就在控制台留一条红字 404。
// 音乐是可选件，缺文件是常态，不能让每次启动都刷三条报错。
// 所以改成**构建时**看一眼目录，缺的曲目干脆不生成加载代码。
//
// 改了 public/audio/ 里的文件之后重新 `npm run build`（或重启 dev）即可。

import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const names = ['menu', 'tide', 'finale']
const exts = ['mp3', 'ogg', 'wav']
const dir = resolve(process.cwd(), 'public/audio')

const found = {}
for (const n of names) {
  for (const e of exts) {
    if (existsSync(resolve(dir, `${n}.${e}`))) {
      found[n] = `audio/${n}.${e}`
      break
    }
  }
}

const body = `// 自动生成（scripts/scan-audio.mjs），别手改。
// 三首曲子按需出现：没有文件就不生成这一项，运行时也就不会去请求它。
export const BGM_FILES: Partial<Record<'menu' | 'tide' | 'finale', string>> = ${JSON.stringify(found, null, 2)}
`
writeFileSync(resolve(process.cwd(), 'src/audio/audio-files.ts'), body, 'utf8')

const list = Object.entries(found)
console.log(list.length > 0 ? `音频清单：${list.map(([k, v]) => `${k} → ${v}`).join(' · ')}` : '音频清单：空（没有背景音乐）')
