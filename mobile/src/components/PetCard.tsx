import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { View } from 'react-native'
import { useMutation, useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import type { PetAction, PetState } from '../../../frontend/src/features/pets/types'
import { api, queryClient, session } from '../api/services'
import { useTheme } from '../theme/ThemeProvider'
import { AppText, Button, Card, Muted, Progress, Title, styles } from './ui'

export function PetCard({ account }: { account: number }) {
  const { t, i18n } = useTranslation('pets')
  const { colors } = useTheme()
  const key = ['pet', account]
  const endpoint = `/pets/${account}`
  const query = useQuery(key, () => api.get<PetState>(endpoint).then(({ data }) => data), {
    refetchOnMount: 'always',
  })
  const mutation = useMutation((action: PetAction) =>
    api.post<PetState>(`${endpoint}/actions`, action).then(({ data }) => data), {
    onMutate: () => queryClient.cancelQueries(key),
    onSuccess: (state) => {
      if (session.getSnapshot().user?.id === account) queryClient.setQueryData(key, state)
    },
    onSettled: (_, __, action) => {
      if (session.getSnapshot().user?.id !== account) return
      if (action.action === 'feed') {
        void queryClient.invalidateQueries(['rewards', account])
        void queryClient.invalidateQueries(['shop-profile', account])
      }
      void queryClient.invalidateQueries(key)
    },
  })
  const state = query.data
  const pet = state?.pet
  const busy = mutation.isLoading || query.isFetching
  const error = (mutation.error || query.error) as { response?: { data?: { detail?: { code?: string } } } } | undefined
  const errorKey = `error.${error?.response?.data?.detail?.code}`

  return (
    <Card>
      <View style={[styles.row, { alignItems: 'center' }]}>
        <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ backgroundColor: colors.accent, borderRadius: 16, padding: 10 }}>
          <MaterialCommunityIcons name={pet?.species ?? 'paw'} color={colors.primary} size={28} />
        </View>
        <View style={{ flex: 1 }}>
          <Title>{t('title')}</Title>
          {pet && <Muted>{t(`species.${pet.species}`)} · {t('level', { level: pet.level })}</Muted>}
        </View>
      </View>
      {error && <AppText accessibilityRole="alert" accessibilityLiveRegion="polite">
        {t(i18n.exists(errorKey, { ns: 'pets' }) ? errorKey : 'error.fallback')}
      </AppText>}
      {(query.isLoading || mutation.isLoading) && <Muted>{t(mutation.isLoading ? 'saving' : 'loading')}</Muted>}
      {state && !pet && <>
        <AppText>{t('intro')}</AppText>
        <Muted>{t('adoptHelp')}</Muted>
        <Button title={t('adoptCat')} disabled={busy} onPress={() => mutation.mutate({ action: 'adopt', species: 'cat' })} />
        <Button secondary title={t('adoptDog')} disabled={busy} onPress={() => mutation.mutate({ action: 'adopt', species: 'dog' })} />
      </>}
      {pet && state && <>
        {pet.enabled ? <>
          <AppText>{t('satiety', { satiety: pet.satiety, max: pet.max_satiety })}</AppText>
          <Progress current={pet.satiety} total={pet.max_satiety} />
          <Muted>{t(pet.buff_active ? 'buffActive' : 'buffHelp', { bonus: pet.buff_exp, threshold: pet.buff_satiety })}</Muted>
          <AppText>{t('exp', { exp: pet.exp, max: pet.max_exp })}</AppText>
          <Muted>{t(
            pet.exp >= pet.max_exp ? 'maxLevel' : pet.studied_today ? 'studyDone' : 'studyHelp',
            { amount: pet.daily_exp },
          )}</Muted>
          <Muted>{t('points', { balance: pet.points_balance })} · {t('foodHelp', { amount: pet.food_satiety })}</Muted>
          {pet.points_balance < pet.food_price && pet.can_feed && <Muted>{t('error.insufficient_points')}</Muted>}
          <Button
            title={t(pet.fed_today ? 'fed' : 'feed', { price: pet.food_price })}
            disabled={busy || !pet.can_feed || pet.points_balance < pet.food_price}
            onPress={() => mutation.mutate({ action: 'feed', day: state.day })}
          />
          <Button
            secondary title={t('claim')} disabled={busy || !pet.study_ready}
            onPress={() => mutation.mutate({ action: 'claim_study', day: state.day })}
          />
        </> : <AppText>{t('paused')}</AppText>}
        <Button
          secondary title={t(pet.enabled ? 'pause' : 'resume')} disabled={busy}
          onPress={() => mutation.mutate({ action: 'set_enabled', enabled: !pet.enabled })}
        />
      </>}
      {(pet?.enabled || !!error) && <Button
        secondary title={t('refresh')} disabled={busy}
        onPress={() => { mutation.reset(); void query.refetch() }}
      />}
    </Card>
  )
}
