import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { View } from 'react-native'
import { useMutation, useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { isAxiosError } from 'axios'
import type { PetAction } from '../../../frontend/src/features/pets/types'
import { api, queryClient, session } from '../api/services'
import { availableFood, canUseFood, createPetsAPI, newInventoryMeal, type InventoryMeal } from '../api/pets'
import { useTheme } from '../theme/ThemeProvider'
import { AppText, Button, Card, Muted, Progress, Title, styles } from './ui'

const petsAPI = createPetsAPI(api)
type CareAction = PetAction | { action: 'inventory_feed'; meal: InventoryMeal }

export function PetCard({ account }: { account: number }) {
  const { t, i18n } = useTranslation('pets')
  const { colors } = useTheme()
  const key = ['pet', account]
  const inventoryKey = ['pet-inventory', account]
  const query = useQuery(key, ({ signal }) => petsAPI.state(account, signal), { refetchOnMount: 'always' })
  const state = query.data
  const pet = state?.pet
  const inventory = useQuery(inventoryKey, ({ signal }) => petsAPI.inventory(account, signal), {
    enabled: !!pet?.enabled, refetchOnMount: 'always',
  })
  const mutation = useMutation((action: CareAction) => action.action === 'inventory_feed'
    ? petsAPI.feed(account, action.meal) : petsAPI.action(account, action), {
    onMutate: () => queryClient.cancelQueries(key),
    onSuccess: (state) => {
      if (session.getSnapshot().user?.id === account) queryClient.setQueryData(key, state)
    },
    onSettled: (_, __, action) => {
      if (session.getSnapshot().user?.id !== account) return
      if (action.action === 'feed' || action.action === 'inventory_feed') {
        void queryClient.invalidateQueries(['rewards', account])
        void queryClient.invalidateQueries(['shop-profile', account])
      }
      void queryClient.invalidateQueries(inventoryKey)
      void queryClient.invalidateQueries(key)
    },
  })
  const busy = mutation.isLoading || query.isFetching
  const error = mutation.error || query.error
  const response = isAxiosError<{ detail?: { code?: string } }>(error) ? error.response : undefined
  const code = response?.data?.detail?.code
  const errorKey = `error.${code}`
  const shopErrorKey = `shop.errors.${code}`
  const previous = mutation.variables?.action === 'inventory_feed' && (!response || response.status >= 500)
    ? mutation.variables : null
  const food = availableFood(inventory.data)
  const limit = inventory.data?.limits.meals_per_day

  return (
    <Card>
      <View style={[styles.row, { alignItems: 'center' }]}>
        <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ backgroundColor: colors.accent, borderRadius: 16, padding: 10 }}>
          <MaterialCommunityIcons name={pet?.species ?? 'paw'} color={colors.primary} size={28} />
        </View>
        <View style={{ flex: 1 }}>
          <Title>{t('title')}</Title>
          {pet && <Muted>{pet.name || t(`species.${pet.species}`)} · {t('level', { level: pet.level })}</Muted>}
        </View>
      </View>
      {!!error && <AppText accessibilityRole="alert" accessibilityLiveRegion="polite">
        {t(i18n.exists(errorKey, { ns: 'pets' }) ? errorKey
          : i18n.exists(shopErrorKey, { ns: 'pets' }) ? shopErrorKey : 'error.fallback')}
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
          <AppText>{t('happiness', { happiness: pet.happiness, max: pet.max_happiness })}</AppText>
          <Progress current={pet.happiness} total={pet.max_happiness} />
          <Muted>{t(pet.buff_active ? 'buffActive' : 'buffHelp', { bonus: pet.buff_exp, threshold: pet.buff_satiety })}</Muted>
          <AppText>{t('exp', { exp: pet.exp, max: pet.max_exp })}</AppText>
          <Muted>{t(
            pet.exp >= pet.max_exp ? 'maxLevel' : pet.studied_today ? 'studyDone' : 'studyHelp',
            { amount: pet.daily_exp },
          )}</Muted>
          <Title>{t('mealOptions')}</Title>
          {limit !== undefined && <Muted>{t('mealLimit', { amount: limit })}</Muted>}
          {pet.fed_today && <AppText>{t('mealUsed')}</AppText>}
          {!pet.can_feed && !pet.fed_today && <Muted>{t('full')}</Muted>}
          <Title>{t('shop.inventory')}</Title>
          {inventory.isLoading && <Muted>{t('loading')}</Muted>}
          {inventory.isError && <AppText accessibilityRole="alert">{t('mealInventoryError')}</AppText>}
          {inventory.isSuccess && !food.length && <Muted>{t('mealInventoryEmpty')}</Muted>}
          {food.map(item => {
            const name = t(`shop.items.${item.id}.name`, { defaultValue: item.name_vi })
            return <View key={item.id} style={{ gap: 6 }}>
              <AppText>{name} · {t('shop.quantity', { amount: item.quantity })}</AppText>
              <Button title={t('shop.feedItem', { name })} secondary
                disabled={busy || inventory.isFetching || inventory.isError || !canUseFood(state, inventory.data, item)}
                onPress={() => mutation.mutate({ action: 'inventory_feed', meal: newInventoryMeal(item.id, state.day) })} />
            </View>
          })}
          {!!error && previous && <Button title={t('mealRetry')} secondary disabled={busy} onPress={() => mutation.mutate(previous)} />}
          <Title>{t('meal')}</Title>
          <Muted>{t('points', { balance: pet.points_balance })} · {t('mealHelp', { satiety: pet.food_satiety, happiness: pet.food_happiness })}</Muted>
          {pet.points_balance < pet.food_price && pet.can_feed && <Muted>{t('error.insufficient_points')}</Muted>}
          <Button secondary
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
        onPress={() => { mutation.reset(); void query.refetch(); if (pet?.enabled) void inventory.refetch() }}
      />}
    </Card>
  )
}
