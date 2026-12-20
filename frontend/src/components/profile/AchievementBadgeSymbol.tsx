import { Award, BookOpen, CalendarCheck, ClipboardCheck, Flame, Gamepad2, Headphones, Languages, Layers, Library, MessagesSquare, PenTool } from 'lucide-react'
import { getAchievementBadgeIcon } from '../../services/achievementBadge'
import type { LearningBadge } from '../../services/badgeTypes'
import { AchievementBadge } from '../AchievementBadge'

const icons = { BookOpen, CalendarCheck, ClipboardCheck, Flame, Gamepad2, Headphones, Languages, Layers, Library, MessagesSquare, PenTool }

export function AchievementBadgeSymbol({ badge, size }: { badge: LearningBadge; size?: number }) {
  const name = getAchievementBadgeIcon(badge.group, badge.icon)
  const Icon = name ? icons[name] : Award
  return <AchievementBadge tier={badge.tier} unlocked={Boolean(badge.earned_at)} size={size} icon={<Icon />} />
}
