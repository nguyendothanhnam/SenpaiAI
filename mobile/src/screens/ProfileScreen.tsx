import { KeyboardInput as TextInput, KeyboardFlatList as FlatList, KeyboardLayout } from '../components/KeyboardLayout'
import { useState } from 'react'
import { View } from 'react-native'
import { useMutation, useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { router } from 'expo-router'
import { badgeKey } from '../../../frontend/src/services/badgeTypes'
import { authAPI, dailyAPI, queryClient, rewardsAPI, session } from '../api/services'
import { personalAPI } from '../api/phase3'
import { useAuth } from '../auth/AuthProvider'
import { publishProfile } from '../auth/profile'
import { useTheme } from '../theme/ThemeProvider'
import { isValidUsername } from '../utils/validation'
import { formatServerDate } from '../utils/date'
import { AppText, Button, Card, ErrorNotice, Muted, Title, styles } from '../components/ui'
import { GroupedListCard, ListRow } from '../components/GroupedListCard'
import { InfoBottomSheet } from '../components/InfoBottomSheet'
import { HorizontalFilterChips } from '../components/SelectionBar'
import { SkeletonList } from '../components/SkeletonList'
import { getErrorMessage } from '../utils/getErrorMessage'
import { PlacementProfile } from '../components/placement/PlacementProfile'
import ProfileAvatar from '../components/ProfileAvatar'
import AvatarPicker from '../components/AvatarPicker'
import BadgeGlyph from '../components/BadgeGlyph'
import { getPinnedBadges } from '../features/badges/logic'
import { useBadgeCollection } from '../features/badges/useBadges'

export function ProfileScreen() {
  const { user, logout } = useAuth(); const { t, i18n } = useTranslation('profile'); const { t: mobile } = useTranslation('mobile'); const { colors } = useTheme();
  const profile = useQuery(['profile', user?.id], authAPI.me, { enabled: !!user, onSuccess: data => session.updateUser(data) })
  const rewards = useQuery(['rewards', user?.id], rewardsAPI.me, { enabled: !!user })
  const history = useQuery(['daily-history', user?.id, 30], () => dailyAPI.history(30), { enabled: !!user })
  const badges = useBadgeCollection(user?.id)
  const pinned = getPinnedBadges(badges.data?.items ?? [])
  const [editing, setEditing] = useState(false); const [username, setUsername] = useState(''); const [target, setTarget] = useState(''); const [goals, setGoals] = useState(''); const [invalid, setInvalid] = useState(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const current = user || profile.data
  const save = useMutation(() => personalAPI.update({ username: username.trim(), learning_goals: [...new Set([...goals.split('\n').map(g => g.trim()).filter(Boolean), ...(target ? [`JLPT ${target}`] : [])])] }), { onMutate: () => queryClient.cancelQueries(['profile', user?.id]), onSuccess: async data => { await publishProfile(queryClient, session, data); setEditing(false) } })
  const field = [styles.field, { color: colors.text, backgroundColor: colors.bgElevated, borderColor: colors.border }]
  return <KeyboardLayout style={{ flex: 1, backgroundColor: colors.screen }}><FlatList data={history.data || []} keyExtractor={d => d.date} contentContainerStyle={[styles.screen, { paddingBottom: 24 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" refreshing={profile.isRefetching || rewards.isRefetching || history.isRefetching || badges.isRefetching} onRefresh={() => { void profile.refetch(); void rewards.refetch(); void history.refetch(); if (user) void badges.refetch() }} ListHeaderComponent={<View style={{ gap: 18 }}>
    <Title>{t('title')}</Title>{profile.isLoading && <SkeletonList count={1} />}{profile.isError && <ErrorNotice message={getErrorMessage(profile.error, i18n)} retry={() => void profile.refetch()} />}
    {current && <Card><View style={styles.row}>
      <ProfileAvatar user={current} />
      <Button secondary title={t('avatar.edit')} disabled={save.isLoading} onPress={() => setAvatarOpen(true)} />
    </View>
    {avatarOpen && <AvatarPicker user={current} onClose={() => setAvatarOpen(false)} onSaved={async avatar => {
      const latest = session.getSnapshot().user
      if (latest?.id === current.id) await publishProfile(queryClient, session, { ...latest, ...avatar })
    }} />}
    <AppText selectable>{t('email')}: {current.email}</AppText>{editing ? <>
      <AppText>{t('username')}</AppText><TextInput value={username} onChangeText={setUsername} autoCapitalize="none" editable={!save.isLoading} accessibilityLabel={t('username')} style={field} />{invalid && <ErrorNotice message={i18n.t('validation.usernameInvalid', { ns: 'auth' })} />}
      <AppText>{t('currentLevel')}: {current?.current_jlpt_level}</AppText><Muted>{t('levelFromPlacement')}</Muted>
      <AppText>{mobile('phase3.targetLevel')}</AppText><HorizontalFilterChips label={mobile('phase3.targetLevel')} value={target} options={['', 'N5', 'N4', 'N3', 'N2', 'N1'].map(value => ({ value, label: value || mobile('phase3.noTarget'), disabled: save.isLoading }))} onSelect={setTarget} />
      <AppText>{t('learningGoals')}</AppText><Muted>{mobile('phase3.goalsHint')}</Muted><TextInput multiline value={goals} onChangeText={setGoals} editable={!save.isLoading} accessibilityLabel={t('learningGoals')} style={[field, { minHeight: 100, textAlignVertical: 'top' }]} />
      {save.isError && <ErrorNotice message={getErrorMessage(save.error, i18n)} />}<Button variant="primary" title={mobile(save.isLoading ? 'loading' : 'phase2.save')} disabled={save.isLoading} onPress={() => { const valid = isValidUsername(username.trim()); setInvalid(!valid); if (valid) save.mutate() }} /><Button variant="text" title={mobile('phase2.cancel')} disabled={save.isLoading} onPress={() => setEditing(false)} />
    </> : <><Title>{current.username}</Title><AppText>{t('currentLevel')}: {current.current_jlpt_level}</AppText><AppText>{i18n.t('rewardPoints', { ns: 'nav' })}: {rewards.data?.points_balance ?? '—'}</AppText>{current.learning_goals.map((g, n) => <AppText selectable key={n}>{g}</AppText>)}<Muted>{t('memberSince')}: {new Date(current.created_at).toLocaleDateString(i18n.language === 'en' ? 'en-US' : 'vi-VN')}</Muted><Button secondary title={mobile('phase3.editProfile')} onPress={() => { setUsername(current.username); setTarget(current.learning_goals.find(g => /^JLPT N[1-5]$/.test(g))?.slice(-2) || ''); setGoals(current.learning_goals.filter(g => !/^JLPT N[1-5]$/.test(g)).join('\n')); setInvalid(false); setEditing(true); save.reset() }} /></>}</Card>}
    <Card><View style={styles.row}><Title>{t('rewards')}</Title><InfoBottomSheet title={t('rewards')}>{t('pointsExplanation')}</InfoBottomSheet></View>{rewards.isLoading && <SkeletonList count={1} />}{rewards.isError && <ErrorNotice message={getErrorMessage(rewards.error, i18n)} retry={() => void rewards.refetch()} />}{rewards.data && <><AppText>{t('pointsBalance')}: {rewards.data.points_balance}</AppText><AppText>{t('currentStreak')}: {rewards.data.current_streak}</AppText><AppText>{t('longestStreak')}: {rewards.data.longest_streak}</AppText></>}</Card>
    <GroupedListCard>
      <ListRow icon="ribbon-outline" title={t('badges.title')} onPress={() => router.push('/badges')} />
      <ListRow icon="school-outline" title={mobile('parity.learning')} onPress={() => router.push('/learning')} />
      <ListRow icon="color-palette-outline" title={i18n.t('themeShop', { ns: 'settings' })} onPress={() => router.push('/theme-shop')} />
      <ListRow icon="sparkles-outline" title={i18n.t('aiPlan', { ns: 'nav' })} onPress={() => router.push('/ai-plan')} />
      <ListRow icon="settings-outline" title={i18n.t('settings', { ns: 'nav' })} onPress={() => router.push('/(tabs)/personal/settings')} />
      <ListRow icon="log-out-outline" tone="danger" title={i18n.t('signOut', { ns: 'nav' })} onPress={() => void logout()} />
    </GroupedListCard>
    {pinned.length > 0 && <Card>
      <AppText accessibilityRole="header" style={{ fontWeight: '700' }}>{t('badges.pinnedList')}</AppText>
      {pinned.map(badge => <ListRow key={badgeKey(badge)}
        title={t(badge.name_key)} subtitle={t(`badges.tiers.${badge.tier}`)}
        trailing={<BadgeGlyph badge={badge} />} onPress={() => router.push('/badges')} />)}
    </Card>}
    <PlacementProfile />
    <Title>{mobile('phase3.recentHistory')}</Title>{history.isError && <ErrorNotice message={getErrorMessage(history.error, i18n)} retry={() => void history.refetch()} />}{history.isLoading && <SkeletonList count={1} />}{history.data?.length === 0 && <Muted>{t('calendarEmpty')}</Muted>}
  </View>} renderItem={({ item }) => <Card style={{ marginTop: 10 }}><AppText>{formatServerDate(item.date, i18n.language)}</AppText><AppText>{mobile('phase3.historyRow', { correct: item.correct_count, total: item.total_items, points: item.points_awarded })}</AppText></Card>} /></KeyboardLayout>
}
