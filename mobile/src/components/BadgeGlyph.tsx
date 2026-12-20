import type { ComponentProps } from 'react'
import Ionicons from '@expo/vector-icons/Ionicons'
import { achievementBadgeIconScale, getAchievementBadgeIcon, type AchievementIcon } from '../../../frontend/src/services/achievementBadge'
import type { LearningBadge } from '../../../frontend/src/services/badgeTypes'
import { AchievementBadge } from './AchievementBadge'

const icons: Readonly<Record<AchievementIcon, ComponentProps<typeof Ionicons>['name']>> = {
  Flame: 'flame-outline',
  CalendarCheck: 'calendar-outline',
  BookOpen: 'book-outline',
  Languages: 'language-outline',
  PenTool: 'pencil-outline',
  Headphones: 'headset-outline',
  Layers: 'layers-outline',
  Gamepad2: 'game-controller-outline',
  ClipboardCheck: 'clipboard-outline',
  Library: 'library-outline',
  MessagesSquare: 'chatbubbles-outline',
}

export default function BadgeGlyph({ badge, size = 40 }: { badge: LearningBadge; size?: number }) {
  const icon = getAchievementBadgeIcon(badge.group, badge.icon)
  return <AchievementBadge tier={badge.tier} unlocked={Boolean(badge.earned_at)} size={size}
    icon={<Ionicons name={icon ? icons[icon] : 'ribbon-outline'} size={size * achievementBadgeIconScale} accessible={false} />} />
}
