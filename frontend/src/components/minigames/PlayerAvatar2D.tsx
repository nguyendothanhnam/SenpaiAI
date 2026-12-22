export interface PlayerAvatar2DProps {
  state: 'idle' | 'attack' | 'hurt' | 'victory' | 'defeated'
  hit?: boolean
  celebrate?: boolean
}

export default function PlayerAvatar2D({ state, hit, celebrate }: PlayerAvatar2DProps) {
  return <div className="battle-player-motion" data-state={state} data-hit={hit}>
    <svg className="battle-player-art" data-celebrate={celebrate} viewBox="0 0 180 154" aria-hidden="true">
      <g stroke="#422c29" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M70 52 45 49 23 57 38 60 27 70 65 62Z" fill="#ea580c" />
        <path d="m62 117-6 16-11 6q-2 5 5 6h23l8-22m10-1 9 23h22q6-2 2-6l-13-7-5-16" fill="#543e3d" />
        <path d="M63 83 54 118q18 13 34 3 17 10 33-3l-13-34q-23-13-45-1Z" fill="#fff7ed" />
        <path d="m68 82 24 29 15 12 14-5-12-34-24-3Z" fill="#f97316" />
        <path d="m59 105 31 3 24-3 3 9-27 7-34-6Z" fill="#9a3412" />
        <path d="m59 87-12 10q-5 7 4 11l16-9" fill="#fb923c" />
        <path d="M61 59q-9-22 1-32 7-13 28-13 25 0 32 21 7 18-7 25Z" fill="#543e3d" />
        <path d="M65 50q1-13 15-14 7 9 23 9l13-5 4 16q3 25-25 27-24 2-29-17-13 2-13-8 1-7 12-8Z" fill="#ffd0a8" />
        <path d="M58 46q29-16 61-5l3 8q-35-8-62 5Z" fill="#fff7ed" />
        <path d="m88 43 5 3-5 3-5-2Z" fill="#f97316" stroke="none" />
        <path d="M85 58v4m23-5v4m-17 9q6 4 11-1" fill="none" />
        <path d="M77 67h4m31-1h4" stroke="#e77f71" />
        <g className="battle-katana">
          <path d="m121 97 39-50q10-11 12-26-12 13-22 18l-39 50Z" fill="#eafaff" />
          <path d="m122 88 36-46" stroke="#79b1c3" />
          <path d="m114 92-13 16" stroke="#422c29" strokeWidth="8" />
          <path d="m111 89 10 8" stroke="#fb923c" strokeWidth="5" />
          <path d="m105 85 3 8 4 1q6 7-2 11l-6-3-7-12" fill="#ffd0a8" />
        </g>
      </g>
    </svg>
  </div>
}
