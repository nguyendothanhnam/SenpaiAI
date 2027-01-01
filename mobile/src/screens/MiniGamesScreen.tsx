import type { Game, Level } from '@games/types'
import { GameGuide } from '../components/minigames/GameGuide'
import { useCallback, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { router, useFocusEffect } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { allowedLevels } from '@games/level-policy'
import { GAMES, LEVELS } from '@games/types'
import { availability } from '@games/availability'
import type { StatStore } from '@games/stats'
import { useAuth } from '../auth/AuthProvider'
import { gameStore } from '../features/minigames/native'
import { AppText, Button, Card, EmptyBanner, ErrorNotice, IconButton, Screen } from '../components/ui'
import { InfoBottomSheet } from '../components/InfoBottomSheet'
import { HorizontalFilterChips } from '../components/SelectionBar'
import { nativeThemes, useTheme } from '../theme/ThemeProvider'
import { colorAlpha, gradientColors, readableText } from '../theme/nativeStyle'
import { CoinOverview } from '../components/minigames/CoinOverview'

const GAME_ICONS: Record<Game, keyof typeof Ionicons.glyphMap> = {
  falling: 'text-outline', shiritori: 'link-outline', cipher: 'key-outline',
  memory: 'grid-outline', battle: 'shield-outline', workshop: 'construct-outline',
  wordsearch: 'search-outline', ninja: 'flash-outline', missing: 'brush-outline',
}
type Filter = 'all' | Level

export function MiniGamesScreen() {
  const { t, i18n } = useTranslation('common'), { t: m } = useTranslation('mobile'), { user } = useAuth()
  const { colors } = useTheme()
  const [guide, setGuide] = useState<Game>()
  const [filter, setFilter] = useState<Filter>('all')
  const [stats, setStats] = useState<StatStore>({ version: 1, entries: {} }), [error, setError] = useState(false)
  const load = useCallback(() => {
    let alive = true
    setStats({ version: 1, entries: {} })
    setError(false)
    if (user) void gameStore.read(String(user.id)).then(value => { if (alive) setStats(value) }).catch(() => { if (alive) setError(true) })
    return () => { alive = false }
  }, [user])
  useFocusEffect(load)
  const currentLevel = user?.current_jlpt_level
  const allowed = allowedLevels(currentLevel)
  const catalog = useMemo(() => GAMES.map(game => ({ game, levels: allowedLevels(currentLevel).filter(level => availability(game, level).enabled) })), [currentLevel])
  const games = catalog.filter(item => filter === 'all' || item.levels.includes(filter as Level))
  const secondaryText = readableText(colors.accent, colors.primary, [colors.text])
  // Reuse the existing amber stop of Classic's gradient for this semantic trophy
  // indicator; all navigation, level and action colors follow the active theme.
  const trophy = gradientColors(nativeThemes.classic.palettes.light.primaryGradient, colors.primary)[1]
  return <Screen>
    {!!user && <Card>
      <AppText accessibilityRole="header" style={layout.name}>{m('battleRooms.title')}</AppText>
      <View style={layout.actions}>
        <Button title={t('roomBattle.create')} icon="people-outline" style={layout.play} onPress={() => router.push({ pathname: '/games/rooms', params: { mode: 'create' } })} />
        <Button title={m('battleRooms.enterCode')} style={layout.play} onPress={() => router.push({ pathname: '/games/rooms', params: { mode: 'join' } })} />
      </View>
    </Card>}
    {!!user && <CoinOverview account={user.id} />}
    <View style={layout.heading}>
      <View style={layout.names}><AppText style={layout.name}>{t('minigames.title')}</AppText></View>
      <InfoBottomSheet title={t('minigames.title')}><AppText>{m('minigames.catalog.notice')}</AppText></InfoBottomSheet>
    </View>
    {error && <ErrorNotice message={m('minigames.storageError')} />}
    {guide && <GameGuide game={guide} onClose={() => setGuide(undefined)} />}
    <HorizontalFilterChips label={m('minigames.catalog.filterLabel')} value={filter} onSelect={setFilter} options={(['all', ...LEVELS] as const).map(value => {
      const locked = value !== 'all' && !allowed.includes(value)
      const label = value === 'all' ? m('minigames.catalog.all') : value
      return { value, label, disabled: locked, accessibilityLabel: locked ? t('arcade.lockedLevel', { level: value }) : label }
    })} />
    {!games.length && <EmptyBanner icon="game-controller-outline" label={m('minigames.catalog.empty')} />}
    {games.map(({ game, levels }) => {
      const score = Math.max(0, ...Object.entries(stats.entries).filter(([key]) => key.startsWith(`${game}:`)).map(([, value]) => value.highScore))
      const name = t(`minigames.games.${game}.name`)
      return <Card key={game} style={layout.card}>
        <View style={layout.heading}>
          <View style={layout.identity}>
            <View style={[layout.icon, { backgroundColor: colors.accent }]}><Ionicons name={GAME_ICONS[game]} size={23} color={secondaryText} /></View>
            <View style={layout.names}>
              <AppText accessibilityRole="header" style={layout.name}>{name}</AppText>
              <AppText style={[layout.japanese, { color: colors.textMuted }]}>{m(`minigames.catalog.japanese.${game}`)}</AppText>
            </View>
          </View>
          <IconButton icon="help-circle-outline" label={`${t('gameHelp.title')} · ${name}`} onPress={() => setGuide(game)} />
        </View>
        <AppText numberOfLines={2} accessibilityLabel={t(`minigames.games.${game}.description`)} style={[layout.description, { color: colors.textMuted }]}>{t(`minigames.games.${game}.description`)}</AppText>
        <View accessible accessibilityLabel={t('minigames.suggestLevels', { levels: levels.join(', ') })} style={layout.levels}>
          {LEVELS.map(level => <View key={level} accessibilityLabel={t(!allowed.includes(level)?'arcade.lockedLevel':levels.includes(level)?'arcade.availableLevel':'arcade.unavailableLevel',{level})} style={[layout.levelBadge, { backgroundColor: colors.accent,opacity:allowed.includes(level)?1:0.45 }]}>{!allowed.includes(level)&&<Ionicons name="lock-closed-outline" size={10} color={secondaryText}/>}<AppText style={[layout.levelText, { color: secondaryText }]}>{level}</AppText></View>)}
          {!levels.length && <AppText style={[layout.levelText, { color: colors.textMuted }]}>{t('minigames.noLevels')} {t('kanjiSearch.addData')}</AppText>}
        </View>
        <View style={layout.actions}>
          <View accessible accessibilityLabel={t('minigames.highScore', { score })} style={[layout.record, { backgroundColor: score > 0 ? colorAlpha(trophy, 0.14) : colors.bgElevated, borderColor: score > 0 ? colorAlpha(trophy, 0.35) : colors.border }]}>
            <Ionicons name="trophy-outline" size={14} color={score > 0 ? trophy : colors.textMuted} />
            <View style={layout.recordText}>
              <AppText style={[layout.recordLabel, { color: colors.textMuted }]}>{m('minigames.catalog.record')}</AppText>
              <AppText numberOfLines={1} style={[layout.recordScore, { color: score > 0 ? readableText(colors.card, trophy, [colors.text]) : colors.textMuted }]}>{score.toLocaleString(i18n.resolvedLanguage === 'en' ? 'en-US' : 'vi-VN')}</AppText>
            </View>
          </View>
          <Button variant="primary" icon="play" title={m('minigames.catalog.playNow')} accessibilityLabel={`${m('minigames.catalog.playNow')} · ${name}`} style={layout.play}
            onPress={() => router.push({ pathname: '/games/[game]', params: { game, level: filter === 'all' ? currentLevel : filter } })} />
        </View>
      </Card>
    })}
  </Screen>
}

const layout = StyleSheet.create({
  card: { padding: 14, gap: 12, borderRadius: 18 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  identity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  names: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  japanese: { fontSize: 11, lineHeight: 16 },
  record: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '34%', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  recordText: { flexShrink: 1 },
  recordLabel: { fontSize: 10, lineHeight: 14 },
  recordScore: { fontSize: 12, lineHeight: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  description: { fontSize: 13, lineHeight: 20 },
  levels: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  levelBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 7 },
  levelText: { fontSize: 11, lineHeight: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  play: { flex: 1 },
})
