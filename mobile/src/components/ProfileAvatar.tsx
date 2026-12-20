import { useState } from 'react'
import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import sakura from '../../../frontend/public/avatars/sakura.webp'
import ume from '../../../frontend/public/avatars/ume.webp'
import bamboo from '../../../frontend/public/avatars/bamboo.webp'
import maple from '../../../frontend/public/avatars/maple.webp'
import fuji from '../../../frontend/public/avatars/fuji.webp'
import wave from '../../../frontend/public/avatars/wave.webp'
import moon from '../../../frontend/public/avatars/moon.webp'
import sunrise from '../../../frontend/public/avatars/sunrise.webp'
import fan from '../../../frontend/public/avatars/fan.webp'
import lantern from '../../../frontend/public/avatars/lantern.webp'
import origami from '../../../frontend/public/avatars/origami.webp'
import daruma from '../../../frontend/public/avatars/daruma.webp'
import { avatarImagePath, type UserAvatar } from '../../../frontend/src/services/avatarTypes'
import { useTheme } from '../theme/ThemeProvider'
import { authAPI } from '../api/services'
import { AppText } from './ui'

const presetImages: Record<string, ImageSourcePropType> = {
  sakura, ume, bamboo, maple, fuji, wave, moon, sunrise, fan, lantern, origami, daruma,
}

const palette: Record<string, readonly [string, string]> = {
  rose: ['#fecdd3', '#4c0519'],
  amber: ['#fde68a', '#451a03'],
  jade: ['#a7f3d0', '#022c22'],
  sky: ['#bae6fd', '#082f49'],
  violet: ['#ddd6fe', '#2e1065'],
}

export default function ProfileAvatar({ user, size = 64, photo, decorative = false }: {
  user: UserAvatar & { username: string }
  size?: number
  photo?: string
  decorative?: boolean
}) {
  const { t } = useTranslation('profile')
  const { colors } = useTheme()
  const [failed, setFailed] = useState<string>()
  const remote = !photo && user.avatar_type === 'upload' ? avatarImagePath(user.avatar_asset_path) : null
  const image = useQuery(['avatar-image', remote], () => remote ? authAPI.avatarImage(remote) : undefined,
    { enabled: Boolean(remote), retry: false, staleTime: 60_000, cacheTime: 60_000 })
  const code = user.avatar_code || ''
  const uri = photo || image.data
  const key = photo || remote || code
  const source = uri ? { uri } : user.avatar_type === 'preset' && Object.prototype.hasOwnProperty.call(presetImages, code)
    ? presetImages[code]
    : undefined
  const color = user.avatar_color || ''
  const [backgroundColor, textColor] = Object.prototype.hasOwnProperty.call(palette, color)
    ? palette[color]
    : [colors.accent, colors.text]
  return <View accessible={!decorative} accessibilityRole={decorative ? undefined : 'image'}
    accessibilityLabel={decorative ? undefined : t('avatar.label', { username: user.username })}
    importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
    style={[styles.frame, { width: size, height: size, borderRadius: size / 4, borderColor: colors.border, backgroundColor }]}>
    {source && failed !== key
      ? <Image source={source} style={StyleSheet.absoluteFill} resizeMode="cover" accessible={false} onError={() => setFailed(key)} />
      : <AppText style={{ color: textColor, fontWeight: '700', fontSize: size / 2.5 }}>{Array.from(user.username.trim())[0]?.toUpperCase() || '?'}</AppText>}
  </View>
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
})
