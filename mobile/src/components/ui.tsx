import type { ComponentProps, PropsWithChildren } from 'react'
import Ionicons from '@expo/vector-icons/Ionicons'
import appIcon from '../../assets/icon.png'
import { ActivityIndicator, Image, Pressable, RefreshControl, StyleSheet, Text, View, type TextProps, type ViewProps } from 'react-native'
import { KeyboardLayout, KeyboardScrollView } from './KeyboardLayout'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/ThemeProvider'
import { readableText } from '../theme/nativeStyle'

export function AppText({ style, ...props }: TextProps) {
  const { colors } = useTheme()
  return <Text {...props} style={[{ color: colors.text, fontSize: 16, lineHeight: 24 }, style]} />
}

export function Title({ children }: PropsWithChildren) {
  return <AppText accessibilityRole="header" style={{ fontSize: 26, fontWeight: '700', lineHeight: 34 }}>{children}</AppText>
}

export function Muted({ children }: PropsWithChildren) {
  const { colors } = useTheme()
  return <AppText style={{ color: colors.textMuted }}>{children}</AppText>
}

export function Card({ style, ...props }: ViewProps) {
  const { colors } = useTheme()
  return <View {...props} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }, style]} />
}

type ButtonVariant = 'primary' | 'secondary' | 'text'
type ButtonProps = {
  title: string
  onPress: () => void
  disabled?: boolean
  secondary?: boolean
  selected?: boolean
  variant?: ButtonVariant
  accessibilityLabel?: string
  icon?: ComponentProps<typeof Ionicons>['name']
  style?: ViewProps['style']
}

export function Button({ title, onPress, disabled, secondary, selected = false,
  variant = 'secondary', accessibilityLabel, icon, style }: ButtonProps) {
  const { colors } = useTheme()
  const active = selected || (secondary === false && variant === 'secondary')
  const background = variant === 'primary' ? colors.primary : active ? colors.accent : colors.card
  const foreground = readableText(variant === 'text' ? colors.card : background,
    variant === 'primary' ? colors.primaryContrast : colors.text, [colors.text, colors.primaryContrast, colors.bg])
  return <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled: !!disabled, selected: active }}
    accessibilityLabel={accessibilityLabel}
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => [styles.button, {
      opacity: disabled ? 0.56 : pressed ? 0.75 : 1,
      backgroundColor: variant === 'text' ? 'transparent' : background,
      borderWidth: variant === 'text' || variant === 'primary' ? 0 : 1,
      borderColor: active ? colors.primary : colors.border,
    }, style]}
  >
    {icon && <Ionicons name={icon} size={17} color={foreground} accessible={false} />}
    <AppText style={{ color: foreground, flexShrink: 1, textAlign: 'center', fontWeight: '600' }}>{title}</AppText>
  </Pressable>
}

type TierProps = Omit<ButtonProps, 'variant' | 'secondary'>
export const PrimaryButton = (props: TierProps) => <Button {...props} variant="primary" />
export const SecondaryButton = (props: TierProps) => <Button {...props} variant="secondary" />
export const TextButton = (props: TierProps) => <Button {...props} variant="text" />

export function IconButton({ icon, label, onPress, disabled, style }: {
  icon: NonNullable<ButtonProps['icon']>
  label: string
  onPress: () => void
  disabled?: boolean
  style?: ViewProps['style']
}) {
  const { colors } = useTheme()
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.56 : pressed ? 0.65 : 1 }, style]}>
    <Ionicons name={icon} size={22} color={colors.text} accessible={false} />
  </Pressable>
}

export function EmptyBanner({ label, value, icon }: { label: string; value?: string | number; icon?: ButtonProps['icon'] }) {
  const { colors } = useTheme()
  return <View accessible accessibilityLabel={value === undefined ? label : `${label}: ${value}`}
    style={[styles.banner, { backgroundColor: colors.bgElevated, borderColor: colors.border }]}>
    {icon && <Ionicons name={icon} size={16} color={colors.textMuted} accessible={false} />}
    <AppText numberOfLines={1} style={[styles.bannerLabel, { color: colors.textMuted }]}>{label}</AppText>
    {value !== undefined && <AppText numberOfLines={1} style={styles.bannerValue}>{value}</AppText>}
  </View>
}

export function Screen({ children, refreshing, onRefresh, pullToRefresh = false, scrollEnabled = true, solid = false }: PropsWithChildren<{ refreshing?: boolean; onRefresh?: () => void; pullToRefresh?: boolean; scrollEnabled?: boolean; solid?: boolean }>) {
  const { colors } = useTheme()
  const { t } = useTranslation('mobile')
  return <KeyboardLayout style={{ backgroundColor: solid ? colors.bg : colors.screen }}>
    <KeyboardScrollView scrollEnabled={scrollEnabled} refreshControl={pullToRefresh && onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined} contentContainerStyle={styles.screen}>
      {children}
      {onRefresh && !pullToRefresh && <Button secondary title={t('refresh')} disabled={refreshing} onPress={onRefresh} />}
    </KeyboardScrollView>
  </KeyboardLayout>
}

export function Loading() {
  const { t } = useTranslation('mobile')
  const { colors } = useTheme()
  return <View accessibilityRole="progressbar" style={[styles.loading, { backgroundColor: colors.screen }]}><Image source={appIcon} accessibilityLabel="SenpaiAI" style={{ width: 88, height: 88, borderRadius: 22 }} /><AppText style={{ fontSize: 26, fontWeight: '800', lineHeight: 34, color: colors.primary }}>SenpaiAI</AppText><ActivityIndicator color={colors.primary} size="large" /><AppText>{t('loading')}</AppText></View>
}

export function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  const { t } = useTranslation('mobile')
  return <Card accessibilityLiveRegion="polite"><AppText accessibilityRole="alert">{message}</AppText>{retry && <Button secondary title={t('retry')} onPress={retry} />}</Card>
}

export function Badge({ children }: PropsWithChildren) {
  const { colors } = useTheme()
  return <View style={{ alignSelf: 'flex-start', borderRadius: 30, backgroundColor: colors.accent, paddingHorizontal: 12, paddingVertical: 4 }}><AppText style={{ color: colors.text, fontSize: 12, fontWeight: '600', lineHeight: 18 }}>{children}</AppText></View>
}

export function Progress({ current, total, label }: { current: number; total: number; label?: string }) {
  const { colors } = useTheme()
  const percentage = total > 0 ? Math.min(100, Math.max(0, current / total * 100)) : 0
  return <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: total, now: current }} style={{ height: 9, borderRadius: 9, overflow: 'hidden', backgroundColor: colors.accent }}><View style={{ height: 9, width: `${percentage}%`, backgroundColor: colors.primary, borderRadius: 9 }} /></View>
}

export const styles = StyleSheet.create({
  screen: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40, gap: 20, flexGrow: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  card: { padding: 16, borderWidth: 1, borderRadius: 16, gap: 12 },
  button: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, minHeight: 48, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  banner: { borderWidth: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 12, paddingVertical: 6 },
  bannerLabel: { flex: 1, fontSize: 13, lineHeight: 19 },
  bannerValue: { flexShrink: 1, fontSize: 13, lineHeight: 19, fontWeight: '700', fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
})
