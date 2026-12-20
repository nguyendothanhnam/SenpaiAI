import { router } from 'expo-router'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useTranslation } from 'react-i18next'
import { Pressable, StyleSheet, View } from 'react-native'
import { AppText, Screen, Title, styles } from '../components/ui'
import { InfoBottomSheet } from '../components/InfoBottomSheet'
import { useTheme } from '../theme/ThemeProvider'

export function PracticeScreen() {
  const { t } = useTranslation('mobile')
  const { t: common } = useTranslation('common')
  const { colors } = useTheme()
  const rows = [
    [
      { icon: 'headset-outline', title: t('parity.listening'), summary: t('practiceCards.listening'), route: '/listening' },
      { icon: 'book-outline', title: t('phase2.grammar'), summary: t('practiceCards.grammar'), route: '/grammar' },
    ],
    [
      { icon: 'brush-outline', title: t('phase3.kanji'), summary: t('phase3.kanjiHint'), route: '/kanji' },
      { icon: 'stats-chart-outline', title: t('practiceCards.progressTitle'), summary: t('practiceCards.progress'), route: '/learning' },
    ],
    [
      { icon: 'albums-outline', title: t('phase4.hub'), summary: t('practiceCards.study'), route: '/study' },
      { icon: 'game-controller-outline', title: common('minigames.title'), summary: t('practiceCards.games'), route: '/games' },
    ],
  ] as const
  return <Screen>
    <View style={[styles.row, { alignItems: 'center', justifyContent: 'space-between' }]}>
      <Title>{t('practice')}</Title>
      <InfoBottomSheet title={t('practice')}>
        <AppText>{t('phase2.grammarHint')}</AppText>
        <AppText>{t('phase3.kanjiHint')}</AppText>
        <AppText>{t('phase4.localNotice')}</AppText>
        <AppText>{common('minigames.localNotice')}</AppText>
      </InfoBottomSheet>
    </View>
    <View style={grid.rows}>{rows.map(row => <View key={row[0].route} style={grid.row}>
      {row.map(({ icon, title, summary, route }) => <Pressable key={route} accessibilityRole="button"
        accessibilityLabel={title} accessibilityHint={summary} onPress={() => router.push(route)}
        style={({ pressed }) => [grid.tile, { backgroundColor: pressed ? colors.accent : colors.card, borderColor: colors.border }]}>
        <View style={[grid.icon, { backgroundColor: colors.accent }]}>
          <Ionicons name={icon} size={20} color={colors.text} accessible={false} />
        </View>
        <AppText style={grid.title}>{title}</AppText>
        <AppText numberOfLines={1} style={[grid.summary, { color: colors.textMuted }]}>{summary}</AppText>
      </Pressable>)}
    </View>)}</View>
  </Screen>
}

const grid = StyleSheet.create({
  rows: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minWidth: 0, padding: 10, borderWidth: 1, borderRadius: 16, gap: 4 },
  icon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  title: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  summary: { fontSize: 12, lineHeight: 18 },
})
