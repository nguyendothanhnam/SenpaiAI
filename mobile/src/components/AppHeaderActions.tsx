import { router } from 'expo-router'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { NotificationBell } from './NotificationBell'
import { IconButton } from './ui'

export function AppHeaderActions() {
  const { t } = useTranslation('nav')
  const { t: pets } = useTranslation('pets')
  return <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    <IconButton icon="paw-outline" label={pets('pageTitle')} onPress={() => router.push('/pets')} />
    <NotificationBell />
    <IconButton icon="settings-outline" label={t('settings')} onPress={() => router.push('/(tabs)/personal/settings')} />
  </View>
}
