import { router } from 'expo-router'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { NotificationBell } from './NotificationBell'
import { IconButton } from './ui'

export function AppHeaderActions() {
  const { t } = useTranslation('nav')
  return <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    <NotificationBell />
    <IconButton icon="settings-outline" label={t('settings')} onPress={() => router.push('/(tabs)/personal/settings')} />
  </View>
}
