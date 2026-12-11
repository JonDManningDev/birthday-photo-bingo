const patterns: Record<string, string[]> = {
  camera: ['..kkk...', '.kkkkkk.', 'kwwkkwwk', 'kwwbkkwk', 'kwbwwbwk', 'kwwbbwwk', '.kkkkkk.'],
  heart: ['.rr.rr..', 'rwwrrrr.', 'rrrrrrr.', '.rrrrr..', '..rrr...', '...r....'],
  cake: ['.r..r.r.', '.y..y.y.', '.w..w.w.', 'ppwwwwpp', 'pwpwwpwp', 'tttttttt', 'pppppppp', 'kkkkkkkk'],
  flag: ['.kgggg..', '.kgwwgg.', '.kgggg..', '.k......', '.k......', '.k......', 'kkk.....'],
  gift: ['..p..p..', '...pp...', 'yyyyyyyy', 'ywwppwwy', '.ggppgg.', '.ggppgg.', '.ggppgg.'],
  smile: ['..yyyy..', '.yyyyyy.', 'yykyykyy', 'yyyyyyyy', 'yykyykyy', '.yykkyy.', '..yyyy..'],
  star: ['...y....', '...yy...', '.yyyyyy.', 'yyyyyyyy', '..yyyy..', '..y..y..', '.y....y.'],
  taco: ['..yyyy..', '.yggggy.', 'ygrgrrgy', 'ytttttty', 'yyyyyyyy', '.yyyyyy.'],
  balloon: ['..ppp...', '.pwppp..', '.ppppp..', '..ppp...', '...p....', '...k....', '....k...', '...k....'],
  hand: ['...t.t..', '.t.t.t.t', '.t.t.t.t', '.ttttttt', '..ttttt.', '.tttttt.', '..tttt..', '...tt...'],
  music: ['...bbbbb', '...b...b', '...b...b', '...b...b', '.bbb.bbb', 'bbb.bbb.', '.b...b..'],
  hat: ['...p....', '...y....', '..bby...', '..yyb...', '.bbyyb..', '.yybby..', 'ppppppp.'],
}
const colors: Record<string, string> = {k:'#29443a',w:'#fff5d4',b:'#3ca9ac',y:'#eab648',p:'#bd5481',r:'#d9594b',t:'#b67942',g:'#6a9b4b'}

export function ChallengeArt({artworkKey, className}: {artworkKey: string, className?: string | undefined}) {
  const rows = patterns[artworkKey] ?? patterns.camera!
  return <svg viewBox="0 0 8 8" className={className} aria-hidden="true" shapeRendering="crispEdges">
    {rows.map((row, y) => [...row].map((pixel, x) => colors[pixel] &&
      <rect key={x} x={x} y={y} width="1" height="1" fill={colors[pixel]} />))}
  </svg>
}
