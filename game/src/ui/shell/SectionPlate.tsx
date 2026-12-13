// A cut-away engraving. Each metal lamina has a top, an exposed edge and a bore.
const layers = Array.from({length: 17}, (_, i) => {
  const y = 52 + i * 14, x = 340 - i * 3
  const span = 104 + 24 * Math.sin(i * .49) + (i % 5 === 0 ? 13 : 0)
  const pts = [[-span,20],[-span+48,-29],[34,-82],[span,-36],[span-24,-5],[-5,62]]
  const outline = pts.map(([a,b]) => `${x+a},${y+b}`).join(' ')
  return {x,y,span,outline}
})
export function SectionPlate() {
  return <svg className="press-engraving" aria-hidden="true" viewBox="0 0 540 410" preserveAspectRatio="xMidYMid meet">
    <defs><pattern id="sec-hatch" patternUnits="userSpaceOnUse" width="4" height="4"><path d="M0 4 4 0" stroke="#344844" opacity=".55" strokeWidth=".7"/></pattern></defs>
    <g fill="none" stroke="#687c72" strokeWidth=".7" opacity=".55"><path d="M155 382 507 207M154 365 506 190M96 276 275 365 539 233M161 67 495 230M135 152 406 287"/>
    {Array.from({length:28},(_,i)=><path key={i} d={`M${179+i*11} ${371-i*5.45}l0 -${i%5 ? 4 : 9}`}/>)}</g>
    {layers.map(({x,y,span,outline},i)=><g key={i} transform="translate(0 7)">
      <polygon points={outline} transform="translate(0 8)" fill="#1f302f" stroke="#192623"/>
      <polygon points={outline} fill={i%5===0 ? '#a94050' : '#9da99c'} stroke="#263b37" strokeWidth="1.3"/>
      <polygon points={outline} fill="url(#sec-hatch)"/>
      <path d={`M${x-span},${y+20}l${span-5},42 ${span-19},-67`} fill="none" stroke="#f2f1d9" strokeWidth="2"/>
      <path d={`M${x-32},${y-8}l49,-25 27,13 -49,26z`} fill="#283f3a"/>
    </g>)}
    <g stroke="#a23747" fill="none"><path d="M295 68 239 34H159M308 330l39 34h101"/><circle cx="295" cy="68" r="3"/><circle cx="308" cy="330" r="3"/></g>
    <g fill="#523d39" fontFamily="monospace" fontSize="10"><text x="158" y="29">A — A′</text><text x="390" y="380">SECTION / 01</text></g>
  </svg>
}
