/** Six laminated foils cross a single ray. In hold the ray terminates at the shutter. */
export function OpticalBeam({ mode = 'through' }: { mode?: 'through' | 'hold' | 'broken' }) {
  return <svg className="bo-beam" data-mode={mode} viewBox="0 0 180 58" fill="none" aria-hidden="true">
    <path className="bo-index" d="M2 14V5h31m114 48h30v-9M25 51h95m-85-2v4m16-4v4m16-4v4m16-4v4m16-4v4" />
    {[0,1,2,3,4,5].map(i => <path key={i} className="bo-foil" d={`M${37+i*13} 44l19-32 6-4-19 32z`}/>)}
    <path className="bo-ray" d="M5 32h41l11-3h39l9-3h18" />
    {mode === 'through' ? <path className="bo-ray" d="M123 26l28-13h25m-53 13 27 9h20"/> : mode === 'hold' ? <path className="bo-shutter" d="M125 14v25m7-25v25"/> : <path className="bo-fracture" d="M123 26l9-12-3 15 11-2-9 16m17-18h7m8 0h8"/>}
    <path fill="currentColor" d="m4 29 3 3-3 3-3-3zm119-6 3 3-3 3-3-3z" />
  </svg>
}
