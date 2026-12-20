import { useState, type PropsWithChildren } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/ThemeProvider'
import { AppText, IconButton, TextButton } from './ui'

export function InfoBottomSheet({ title, label = title, children }: PropsWithChildren<{ title: string; label?: string }>) {
  const [open, setOpen] = useState(false)
  const { t } = useTranslation('common')
  const { colors } = useTheme()
  const close = () => setOpen(false)
  return <>
    <IconButton icon="information-circle-outline" label={label} onPress={() => setOpen(true)} />
    <Modal visible={open} transparent onRequestClose={close}>
      <SafeAreaView style={[sheet.root, { backgroundColor: colors.scrim }]} edges={['top', 'bottom', 'left', 'right']}>
        <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal style={[sheet.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={sheet.header}>
            <AppText accessibilityRole="header" style={sheet.title}>{title}</AppText>
            <IconButton icon="close-outline" label={t('dialogs.close')} onPress={close} />
          </View>
          <ScrollView style={sheet.scroll} contentContainerStyle={sheet.content}>
            {typeof children === 'string' ? <AppText>{children}</AppText> : children}
          </ScrollView>
          <View style={[sheet.footer, { borderColor: colors.border }]}>
            <TextButton title={t('dialogs.close')} onPress={close} />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  </>
}

const sheet = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  panel: { maxHeight: '88%', width: '100%', maxWidth: 640, alignSelf: 'center', borderWidth: 1, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 20, paddingRight: 12, paddingTop: 10 },
  title: { flex: 1, fontWeight: '700', fontSize: 19, lineHeight: 26 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  footer: { borderTopWidth: 1, paddingHorizontal: 12, alignItems: 'flex-end' },
})
