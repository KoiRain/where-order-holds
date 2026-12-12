import { useId } from 'react'
import './optical-shell.css'

/** A section through a suspended anchor: the iris stays registered while the crystal indexes. */
export function AnchorOptic({ index = 0 }: { index?: number }) {
  const id = useId().replace(/:/g, '')
  const paint = (name: string) => `url(#${id}-${name})`
  return <svg className="oc-optic" viewBox="0 0 640 384" role="img" aria-label="序锚光学截面：棱晶悬在分度环内，入射光穿过晶面后分束">
    <defs>
      <linearGradient id={`${id}-foil`} x2=".83" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#effffb"/><stop offset=".24" stopColor="#89b4b8"/><stop offset=".52" stopColor="#345358"/><stop offset=".8" stopColor="#789ca1"/><stop offset="1" stopColor="#c8e3df"/></linearGradient>
      <linearGradient id={`${id}-glass`} x2="1" y2=".3"><stop stopColor="#111f22"/><stop offset=".6" stopColor="#598084"/><stop offset="1" stopColor="#bddbdd"/></linearGradient>
      <radialGradient id={`${id}-flare`}><stop stopColor="#effffe"/><stop offset=".09" stopColor="#a7ecf6" stopOpacity=".9"/><stop offset=".32" stopColor="#74cede" stopOpacity=".2"/><stop offset="1" stopColor="#74cede" stopOpacity="0"/></radialGradient>
      <pattern id={`${id}-hatch`} width="5" height="5" patternUnits="userSpaceOnUse"><path d="M-1 1l2-2m-1 6 5-5m-1 6 2-2" stroke="#adc0bd" strokeWidth=".6"/></pattern>
    </defs>
    <g transform="translate(327 192)" fill="none">
      <circle className="launch-vernier" r="144" stroke="#55686b" strokeDasharray="180 19 75 29"/><circle r="127" stroke="#829999" strokeWidth=".7"/>
      <circle r="109" stroke="#9eb4b6" strokeDasharray="1 6"/><path d="M-171 0h342M0-163v326" stroke="#5d7375" strokeDasharray="3 7"/>
      {Array.from({ length: 96 }, (_, i) => <path key={i} d={`M0 -139v${i%8===0 ? 13 : i%2===0 ? 6 : 3}`} transform={`rotate(${i*3.75})`} stroke={i%8===0 ? '#d2e8e5' : '#829b9d'}/>)}
      <g transform={`rotate(${(index%6)*5-14})`}><g className="launch-crystal">
        <path d="M-58-15 0-122 64-24 42 57 0 119-46 48Z" fill={paint('foil')} stroke="#e1efea"/>
        <path d="M0-122 13-27-58-15Zm0 241L-21 22-46 48Z" fill="#cfe2df"/>
        <path d="M0-122 64-24 13-27ZM-21 22 42 57 0 119Z" fill={paint('glass')}/>
        <path d="M-58-15 13-27 64-24 36 4-21 22Z" fill="#21373b" stroke="#9bbbc0"/>
        <path d="M-58-15-21 22 0 119-46 48Z" fill={paint('hatch')}/>
        <path d="M13-27 0-122M36 4 0 119M-58-15 36 4 64-24" stroke="#effffd" strokeOpacity=".78"/>
      </g></g>
      <path className="launch-light" d="M-304 43-67-5 4-4 214-54 305-56 4 3-72 1Z" fill="#96e6ef" opacity=".15"/>
      <path d="M-305 46-68-2 2-1 210-51h91M2 0l218 7h64M2 1l168 40h86" stroke="#aee7e8" strokeWidth="1.2"/>
      <path className="launch-pulse" pathLength="100" d="M-305 46-68-2 2-1 210-51h91" stroke="#d7ffff" strokeWidth="3" strokeDasharray="5 95"/>
      <circle r="35" fill={paint('flare')}/><path d="M-17 0h34M0-8V8" stroke="#e7ffff"/>
    </g>
    <g fill="none" stroke="#95abad"><path d="M60 252v18h47m414-194h43v19M373 106l34-46h72M290 278l-31 45h-77"/><circle cx="373" cy="106" r="3"/><circle cx="290" cy="278" r="3"/></g>
    <g fill="#a8bdbd" fontFamily="Consolas,monospace" fontSize="11" letterSpacing="1.5"><text x="412" y="53">A / INCIDENT</text><text x="183" y="340">B / REFRACTED</text></g>
  </svg>
}

/** Short spectral signature used to identify a window, never an action target. */
export function FilterMark({ channel = 0 }: { channel?: number }) {
  return <svg className="oc-mark" viewBox="0 0 148 46" aria-hidden="true" focusable="false">
    <path d="M0 24h125l18-14M9 29h50m16-13h62" stroke="#64868a" fill="none"/>
    {[0,1,2,3,4].map(i => <g key={i} transform={`translate(${32+i*13} 0)`}>
      <path d="M0 35 17 8h7L7 35Z" fill={i===channel%5?'#bce6e9':'#425d61'} stroke="#91acaf"/>
      <path d="M7 35 24 8v5L10 36Z" fill="#1d3438"/>
    </g>)}<path d="M8 24h90l29 10h16" fill="none" stroke="#c2ecec"/>
  </svg>
}
