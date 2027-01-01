import { useId, type ReactNode } from 'react'
import {
  achievementBadgeGlow, achievementBadgeGloss, achievementBadgeIconScale, achievementBadgeSilverRing, achievementBadgeSize,
  achievementBadgeSparkles, getAchievementBadgeArt,
} from '../services/achievementBadge'
import type { BadgeTier } from '../services/badgeTypes'
import './AchievementBadge.css'

export interface AchievementBadgeProps {
  tier: BadgeTier
  unlocked: boolean
  icon: ReactNode
  size?: number
  label?: string
}

export function AchievementBadge({ tier, unlocked, icon, size = achievementBadgeSize, label }: AchievementBadgeProps) {
  const id = `achievement-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const art = getAchievementBadgeArt(tier, unlocked)
  const iconSize = size * achievementBadgeIconScale
  return <span className="achievement-badge" data-tier={tier} data-unlocked={unlocked}
    aria-hidden={!label || undefined} role={label ? 'img' : undefined} aria-label={label}
    style={{ width: size, height: size, color: art.icon, opacity: art.opacity }}>
    <svg aria-hidden="true" focusable="false" className="achievement-badge-frame" viewBox="0 0 48 48">
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
          {art.gradient.map((color, index) => <stop key={color} offset={index / (art.gradient.length - 1)} stopColor={color} />)}
        </linearGradient>
      </defs>
      {art.glow && <g data-badge-effect="glow" fill="none" stroke={achievementBadgeGlow}>
        <path d={art.outline} strokeWidth={7} opacity={0.10} />
        <path d={art.outline} strokeWidth={4} opacity={0.18} />
      </g>}
      <path d={art.outline} fill={`url(#${id})`} stroke={art.border} strokeWidth={1.25} />
      {art.doubleRing && <path d={achievementBadgeSilverRing} fill="none" stroke={art.border} strokeOpacity={0.72} strokeWidth={0.8} />}
      <path d={art.center} fill={art.surface} stroke={art.border} strokeOpacity={0.4} strokeWidth={tier === 'silver' ? 1.05 : 0.7} />
      {art.gloss && <path data-badge-effect="gloss" d={achievementBadgeGloss} fill="#FFFFFF" opacity={0.38} />}
      {art.sparkles && <path d={achievementBadgeSparkles} fill={art.gradient[art.gradient.length - 1]} stroke={art.border} strokeWidth={0.65} />}
    </svg>
    <span className="achievement-badge-icon" aria-hidden="true"
      style={{ width: iconSize, height: iconSize, fontSize: iconSize }}>{icon}</span>
  </span>
}
