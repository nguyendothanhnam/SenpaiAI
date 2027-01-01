import type { BadgeTier } from './badgeTypes'

export const achievementBadgeSize = 48
export const achievementBadgeIconScale = 0.43

const bronzeOutline = 'M24 5a19 19 0 1 1 0 38 19 19 0 0 1 0-38Z'
const silverOutline = 'M24 4.5a19.5 19.5 0 1 1 0 39 19.5 19.5 0 0 1 0-39Z'
const goldOutline = 'M20.6 5.2q3.4-2 6.8 0l10.2 5.9q3.4 2 3.4 5.9v14q0 3.9-3.4 5.9l-10.2 5.9q-3.4 2-6.8 0l-10.2-5.9Q7 34.9 7 31V17q0-3.9 3.4-5.9Z'
const roundCenter = 'M24 10a14 14 0 1 1 0 28 14 14 0 0 1 0-28Z'
const silverCenter = 'M24 10.8a13.2 13.2 0 1 1 0 26.4 13.2 13.2 0 0 1 0-26.4Z'
const goldCenter = 'M21.8 10.5q2.2-1.3 4.4 0l8.1 4.7q2.2 1.3 2.2 3.9v9.8q0 2.6-2.2 3.9l-8.1 4.7q-2.2 1.3-4.4 0l-8.1-4.7q-2.2-1.3-2.2-3.9v-9.8q0-2.6 2.2-3.9Z'

export const achievementBadgeGloss = 'M8.4 17a17 17 0 0 1 21-9.1l3 1.3L9.5 21Z'
export const achievementBadgeSilverRing = 'M24 7.2a16.8 16.8 0 1 1 0 33.6 16.8 16.8 0 0 1 0-33.6Z'
export const achievementBadgeSparkles = 'M4.5 20.5 7.2 24 4.5 27.5 1.8 24Zm39 0 2.7 3.5-2.7 3.5-2.7-3.5Z'
export const achievementBadgeGlow = '#F59E0B'

const tiers = {
  bronze: {
    outline: bronzeOutline, center: roundCenter,
    gradient: ['#CD7F32', '#E6A972'], border: '#9A5622', surface: '#FDF4EC', icon: '#7C3E12',
  },
  silver: {
    outline: silverOutline, center: silverCenter,
    gradient: ['#94A3B8', '#E2E8F0'], border: '#64748B', surface: '#F4F7FA', icon: '#334155',
  },
  gold: {
    outline: goldOutline, center: goldCenter,
    gradient: ['#D97706', '#F59E0B', '#FDE047'], border: '#B45309', surface: '#FFFBEB', icon: '#92400E',
  },
} as const

const locked = {
  gradient: ['#9CA3AF', '#D1D5DB'], border: '#6B7280', surface: '#F3F4F6', icon: '#374151',
} as const

export function getAchievementBadgeArt(tier: BadgeTier, unlocked: boolean) {
  const frame = tiers[tier]
  return {
    ...frame,
    ...(unlocked ? {} : locked),
    opacity: unlocked ? 1 : 0.55,
    doubleRing: tier === 'silver',
    gloss: unlocked && tier === 'silver',
    glow: unlocked && tier === 'gold',
    sparkles: tier === 'gold',
  }
}

export const achievementBadgeCatalog = {
  streak: { icon: 'Flame', label: 'badges.catalog.streak.group' },
  daily: { icon: 'CalendarCheck', label: 'badges.catalog.daily.group' },
  grammar: { icon: 'BookOpen', label: 'badges.catalog.grammar.group' },
  kanji: { icon: 'Languages', label: 'badges.catalog.kanji.group' },
  writing: { icon: 'PenTool', label: 'badges.catalog.writing.group' },
  listening: { icon: 'Headphones', label: 'badges.catalog.listening.group' },
  flashcard: { icon: 'Layers', label: 'badges.catalog.flashcard.group' },
  minigame: { icon: 'Gamepad2', label: 'badges.catalog.minigame.group' },
  placement: { icon: 'ClipboardCheck', label: 'badges.catalog.placement.group' },
  library: { icon: 'Library', label: 'badges.catalog.library.group' },
  chat: { icon: 'MessagesSquare', label: 'badges.catalog.chat.group' },
} as const

type BadgeCategory = keyof typeof achievementBadgeCatalog
export type AchievementIcon = typeof achievementBadgeCatalog[BadgeCategory]['icon']

const iconNames: ReadonlySet<string> = new Set(Object.values(achievementBadgeCatalog).map(category => category.icon))

export function getAchievementBadgeCategory(group: string) {
  return Object.prototype.hasOwnProperty.call(achievementBadgeCatalog, group)
    ? achievementBadgeCatalog[group as BadgeCategory] : undefined
}

export function getAchievementBadgeIcon(group: string, icon: string): AchievementIcon | undefined {
  return iconNames.has(icon) ? icon as AchievementIcon : getAchievementBadgeCategory(group)?.icon
}

export function getAchievementBadgeLabel(group: string) {
  return getAchievementBadgeCategory(group)?.label ?? 'badges.title'
}
