import { useEffect, useRef, useState } from 'react'
import { hash } from './signalProjection'

const readings = ['相位校准', '序锚回波', '红区扩散', '重扫边界', '滤除串扰', '载波锁定', '检出熵斑']
const signal = (n: number) => 47 + Math.sin(n * 0.19) * 15 + Math.sin(n * 0.71) * 8 + hash(n + 77) * 12
const hex = (n: number) => Math.abs(n).toString(16).toUpperCase().padStart(4, '0')

function Trace({ samples, trend = false }: { samples: number[]; trend?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const { width, height } = canvas
    const step = width / (samples.length - 1)
    ctx.clearRect(0, 0, width, height)
    const yAt = (s: number) => height - (s / 100) * (height - 12) - 6
    const line = (offset = 0) => {
      ctx.beginPath()
      for (let i = 0; i < samples.length; i++) {
        const y = yAt(samples[i]) + offset
        if (i === 0) ctx.moveTo(0, y)
        else ctx.lineTo(i * step, y)
      }
    }
    const hue = trend ? '194,102,123' : '165,204,189'
    line()
    ctx.strokeStyle = `rgba(${hue},.83)`
    ctx.lineWidth = 1.4
    ctx.stroke()
    ctx.fillStyle = ctx.strokeStyle
    ctx.fillRect(width - 5, yAt(samples[samples.length - 1]) - 2, 5, 4)
  }, [samples, trend])
  return <canvas ref={ref} width="288" height="70" />
}

export function DeckTelemetry() {
  const [sample, setSample] = useState(86)
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let timer = 0
    const refresh = () => {
      window.clearInterval(timer)
      if (!document.hidden && !motion.matches) {
        timer = window.setInterval(() => setSample(i => i + 1), 320)
      }
    }
    document.addEventListener('visibilitychange', refresh)
    motion.addEventListener('change', refresh)
    refresh()
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      motion.removeEventListener('change', refresh)
    }
  }, [])
  const scan = Math.floor(sample / 4)
  const waveform = Array.from({ length: 86 }, (_, i) => {
    const x = (sample * 3 + i) * 0.22
    return 50 + Math.sin(x) * (18 + 14 * Math.sin(x * 0.14)) + Math.sin(x * 3.83) * 9
  })
  const trend = Array.from({ length: 36 }, (_, i) => signal(sample - 35 + i))
  const flux = signal(sample)
  return (
    <div className="deck-telemetry" aria-hidden="true">
      <div className="telemetry-rail">
        <span><i />棱境观测网 <b>· 模拟遥测</b></span>
        <span className="telemetry-coordinate">AZ {(32 + Math.sin(sample * 0.11) * 2).toFixed(2)}° <b>/</b> EL {(18 + Math.sin(sample * 0.09) * 0.8).toFixed(2)}°</span>
        <span className="telemetry-entropy">熵潮回波 <strong>{flux.toFixed(2)}</strong></span>
      </div>
      <div className="telemetry-scope">
        <div className="telemetry-heading"><span>序场载波</span><b>{(24 + waveform[85] * 0.09).toFixed(2)} kHz</b></div>
        <div className="telemetry-chart"><Trace samples={waveform} /></div>
        <div className="telemetry-axis"><span>−320 ms</span><span>−160</span><span>0</span></div>
        <div className="telemetry-heading telemetry-entropy"><span>熵潮通量</span><b>{flux.toFixed(2)} Φ/s</b></div>
        <div className="telemetry-chart is-entropy"><Trace samples={trend} trend /></div>
        <div className="telemetry-axis"><span>−11 s</span><span>−5.5</span><span>0</span></div>
      </div>
      <div className="telemetry-relays">
        <div className="telemetry-heading"><span>接触回波</span><b>{hex(scan)}</b></div>
        <table>
          <thead><tr><th>链路</th><th>强度</th><th>相位</th></tr></thead>
          <tbody>
            {Array.from({ length: 6 }, (_, i) => (
              <tr key={i} className={i > 2 ? 'telemetry-entropy' : undefined}>
                <th scope="row">{i > 2 ? 'ENT' : 'ORD'}-{13 + i * 3}</th>
                <td>{(32 + 24 * hash(scan + i * 11)).toFixed(1)}</td>
                <td>{(hash(scan * 5 + i) * 1.42).toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="telemetry-stream">
        <div className="telemetry-heading"><span>解调记录</span><b>RX / {hex(scan * 13)}</b></div>
        <ol>
          {Array.from({ length: 5 }, (_, i) => {
            const frame = scan - 4 + i
            const channel = Math.floor(hash(frame + 180) * readings.length)
            return (
              <li key={frame} className={channel === 2 || channel === 6 ? 'telemetry-entropy' : undefined}>
                <time>{hex(frame * 27)}</time><span>{readings[channel]}</span><b>{hex(Math.floor(hash(frame) * 65535))}</b>
              </li>
            )
          })}
        </ol>
      </div>
      <div className="telemetry-bus">
        <span>接收缓冲</span>
        {Array.from({ length: 12 }, (_, i) => <b key={i}>{hex(Math.floor(hash(sample + i * 41) * 65535))}</b>)}
      </div>
    </div>
  )
}
