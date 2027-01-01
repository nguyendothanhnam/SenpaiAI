import { Children, cloneElement, isValidElement, useId, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg'
import {
  achievementBadgeGlow, achievementBadgeGloss, achievementBadgeIconScale, achievementBadgeSilverRing, achievementBadgeSize,
  achievementBadgeSparkles, getAchievementBadgeArt,
} from '../../../frontend/src/services/achievementBadge'
import type { BadgeTier } from '../../../frontend/src/services/badgeTypes'

export interface AchievementBadgeProps {
  tier: BadgeTier
  unlocked: boolean
  icon: ReactNode
  size?: number
  label?: string
}

type SvgIconProps = { color?: string; fill?: string; stroke?: string; children?: ReactNode }

function tintSvgIcon(icon: ReactNode, color: string): ReactNode {
  if (!isValidElement<SvgIconProps>(icon)) return icon
  const { fill, stroke, children } = icon.props
  return cloneElement(icon, {
    ...(icon.type === Svg ? { color, fill: fill === 'none' || fill === 'transparent' ? fill : color } : {}),
    ...(icon.type !== Svg && fill && fill !== 'none' && fill !== 'transparent' ? { fill: color } : {}),
    ...(stroke && stroke !== 'none' && stroke !== 'transparent' ? { stroke: color } : {}),
    ...(children ? { children: Children.map(children, child => tintSvgIcon(child, color)) } : {}),
  })
}

export function AchievementBadge({ tier, unlocked, icon, size = achievementBadgeSize, label }: AchievementBadgeProps) {
  const id = `achievement-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const art = getAchievementBadgeArt(tier, unlocked)
  const iconSize = size * achievementBadgeIconScale
  let content = icon
  if (typeof icon === 'string' || typeof icon === 'number') {
    content = <Text allowFontScaling={false} style={{ color: art.icon, fontSize: iconSize, fontWeight: '700', includeFontPadding: false }}>{icon}</Text>
  } else if (isValidElement<{ color?: string }>(icon)) {
    content = icon.type === Svg ? tintSvgIcon(icon, art.icon) : cloneElement(icon, { color: art.icon })
  }

  return <View accessible={Boolean(label)} accessibilityRole={label ? 'image' : undefined}
    accessibilityLabel={label} accessibilityElementsHidden={!label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    style={[layout.badge, { width: size, height: size, opacity: art.opacity }]}>
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
            {art.gradient.map((color, index) => <Stop key={color} offset={index / (art.gradient.length - 1)} stopColor={color} />)}
          </LinearGradient>
        </Defs>
        {art.glow && <G fill="none" stroke={achievementBadgeGlow}>
          <Path d={art.outline} strokeWidth={7} opacity={0.10} />
          <Path d={art.outline} strokeWidth={4} opacity={0.18} />
        </G>}
        <Path d={art.outline} fill={`url(#${id})`} stroke={art.border} strokeWidth={1.25} />
        {art.doubleRing && <Path d={achievementBadgeSilverRing} fill="none" stroke={art.border} strokeOpacity={0.72} strokeWidth={0.8} />}
        <Path d={art.center} fill={art.surface} stroke={art.border} strokeOpacity={0.4} strokeWidth={tier === 'silver' ? 1.05 : 0.7} />
        {art.gloss && <Path d={achievementBadgeGloss} fill="#FFFFFF" opacity={0.38} />}
        {art.sparkles && <Path d={achievementBadgeSparkles} fill={art.gradient[art.gradient.length - 1]} stroke={art.border} strokeWidth={0.65} />}
      </Svg>
    </View>
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={layout.badge}>
      {content}
    </View>
  </View>
}

const layout = StyleSheet.create({ badge: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' } })
