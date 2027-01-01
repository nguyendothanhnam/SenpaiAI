export default function MonsterAvatar2D({ state, boss, fall }: {
  state: 'idle' | 'hurt' | 'attack' | 'defeated'
  boss: boolean
  fall?: boolean
}) {
  return <div className="battle-monster-motion" data-state={state} data-fall={fall}>
    <svg className="battle-monster-art" viewBox="0 0 180 154" aria-hidden="true">
      <g stroke="#3d424d" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M53 63Q35 58 37 38L66 56m52 1 24-20q4 21-12 30" fill="#ffbf7c" />
        <path d="M42 88q0-37 45-39 43-2 53 30 6 14 17 21-5 13-20 10-4 14-22 12-8 13-26 2-16 10-27-2-19 5-25-10-16-1-18-13 15 0 23-11Z" fill={boss ? '#f6b2a9' : '#a8d9c4'} />
        <path d="M54 107q1 8 11 6m50 0q9 3 14-5M45 98l-6 5m108-6 4 3" fill="none" opacity=".35" />
        {boss && <><path d="m67 51-5-22 16 7 13-17 11 17 17-8-5 25q-27-7-47-2Z" fill="#ffbd58" /><path d="m90 34 5 6-5 5-5-5Z" fill="#ea580c" stroke="none" /></>}
        <path d="M64 76q7-8 17-2m23 0q9-7 16 0" fill="none" />
        <ellipse cx="70" cy="87" rx="10" ry="12" fill="#fffaf5" /><ellipse cx="108" cy="86" rx="10" ry="12" fill="#fffaf5" />
        <path d="M67 86v3m38-4v3" strokeWidth="4" />
        <path d="M82 98q8 6 17-1-7 17-17 1Z" fill="#824b52" />
        <path d="m85 100 3 4 4-4" fill="#fffaf5" stroke="none" />
        <path d="M54 100h6m59-1h6" stroke={boss ? '#da746b' : '#5fad96'} strokeWidth="4" />
      </g>
    </svg>
  </div>
}
