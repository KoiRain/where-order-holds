import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportText, parseText } from '../src/save/save'

function readSettings(settings: object) {
  return parseText(JSON.stringify({ settings }))!.settings
}

describe('声音设置', () => {
  it('旧档补默认音量，保留自己关掉的开关', () => {
    expect(readSettings({ sfx: false, music: false })).toMatchObject({
      sfx: false, music: false, sfxVolume: 80, musicVolume: 28,
    })
  })

  it('静音值和另一条音量能独立往返导入导出', () => {
    const save = parseText('{"settings":{"sfxVolume":0,"musicVolume":63}}')!
    expect(parseText(exportText(save))!.settings).toMatchObject({ sfxVolume: 0, musicVolume: 63 })
  })

  it('限制超范围的值，非数字用各自的默认档', () => {
    expect(readSettings({ sfxVolume: 101, musicVolume: -1 })).toMatchObject({ sfxVolume: 100, musicVolume: 0 })
    expect(readSettings({ sfxVolume: '50', musicVolume: null })).toMatchObject({ sfxVolume: 80, musicVolume: 28 })
    expect(readSettings({ sfxVolume: 83.7, musicVolume: 27.2 })).toMatchObject({ sfxVolume: 84, musicVolume: 27 })
  })
})

describe('背景音乐播放', () => {
  afterEach(() => {
    vi.doUnmock('../src/audio/audio-files')
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  async function withTrack() {
    class Track {
      volume = 0
      paused = true
      dataset = {}
      style = {}
      play() { this.paused = false; return Promise.resolve() }
      pause = vi.fn(() => { this.paused = true })
      remove = vi.fn()
    }
    vi.doMock('../src/audio/audio-files', () => ({ BGM_FILES: { menu: 'fixture.mp3' } }))
    const tracks: Track[] = []
    let unlock: () => void = () => { throw new Error('未注册音频解锁') }
    let frame: FrameRequestCallback | undefined
    vi.stubGlobal('document', { body: { appendChild: (track: Track) => tracks.push(track) } })
    vi.stubGlobal('window', { addEventListener: (_: string, cb: () => void) => { unlock = cb } })
    vi.stubGlobal('Audio', Track)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 1 })
    vi.stubGlobal('cancelAnimationFrame', () => { frame = undefined })
    const bgm = await import('../src/audio/bgm')
    bgm.armMusic()
    bgm.play('menu')
    unlock()
    return { bgm, track: tracks[0]!, tick: () => frame?.(0) }
  }

  it('拖动音量后，旧淡入不会把音量拉回去', async () => {
    const { bgm, track, tick } = await withTrack()
    bgm.setVolume(60)
    tick()
    expect(track.volume).toBe(0.6)
  })

  it('关闭后再调到零，仍在淡出的曲子立刻静音并清理', async () => {
    const { bgm, track, tick } = await withTrack()
    bgm.setVolume(60)
    bgm.setEnabled(false)
    bgm.setVolume(0)
    expect(track.volume).toBe(0)
    tick()
    expect(track.remove).toHaveBeenCalledOnce()
  })
})
