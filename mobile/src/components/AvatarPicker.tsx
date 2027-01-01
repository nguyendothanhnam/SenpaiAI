import { useRef, useState } from 'react'
import { File } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { isAxiosError } from 'axios'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { avatarErrorKey, type AvatarSelection, type UserAvatar } from '../../../frontend/src/services/avatarTypes'
import type { User } from '../api/types'
import { authAPI } from '../api/services'
import { useTheme } from '../theme/ThemeProvider'
import { Button, ErrorNotice, Muted, AppText, Title } from './ui'
import { SegmentedTabs } from './SelectionBar'
import ProfileAvatar from './ProfileAvatar'

type Tab = 'initials' | 'preset' | 'upload'
const tabs = [
  { value: 'initials', key: 'initials' },
  { value: 'preset', key: 'presets' },
  { value: 'upload', key: 'upload' },
] as const

export default function AvatarPicker({ user, onClose, onSaved }: {
  user: User
  onClose: () => void
  onSaved: (profile: UserAvatar) => Promise<void>
}) {
  const { t, i18n } = useTranslation('profile')
  const { colors } = useTheme()
  const { data, isError, refetch } = useQuery(['avatar-catalog', user.id], authAPI.avatarCatalog, { retry: false })
  const [tabChoice, setTab] = useState<Tab>(user.avatar_type ?? 'initials')
  const [color, setColor] = useState(user.avatar_color || 'theme')
  const [code, setCode] = useState(user.avatar_code || '')
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<'choosing' | 'saving'>()
  const working = useRef(false)
  const upload = data?.upload?.enabled ? data.upload : undefined
  const tab = tabChoice === 'upload' && !upload ? 'initials' : tabChoice
  const preset = data?.presets.find(item => item.code === code)
  const availableColor = data?.colors.includes(color) ? color : 'theme'
  const lang = i18n.resolvedLanguage === 'vi' ? 'vi' : 'en'
  const selection: AvatarSelection | undefined = tab === 'initials' && data
    ? { type: 'initials', color: availableColor === 'theme' ? undefined : availableColor }
    : tab === 'preset' && preset?.unlocked ? { type: 'preset', code } : undefined
  const preview: UserAvatar = tab === 'preset'
    ? { avatar_type: 'preset', avatar_code: code }
    : tab === 'upload' && user.avatar_type === 'upload' ? user
    : { avatar_type: 'initials', avatar_color: availableColor }

  async function pickPhoto() {
    if (!upload || working.current) return
    working.current = true
    setBusy('choosing')
    setError(undefined)
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      setPhoto(undefined)
      if (!asset || !asset.width || !asset.height) setError('uploadFormat')
      else if (asset.fileSize && asset.fileSize > upload.max_bytes) setError('uploadTooLarge')
      else if (asset.width * asset.height > upload.max_pixels || Math.max(asset.width, asset.height) > upload.max_dimension) setError('uploadDimensions')
      else setPhoto(asset)
    } catch {
      setError('pickerError')
    } finally {
      working.current = false
      setBusy(undefined)
    }
  }

  async function save() {
    if (working.current || (!selection && !(tab === 'upload' && upload && photo))) return
    working.current = true
    setBusy('saving')
    setError(undefined)
    try {
      let updated: UserAvatar
      if (selection) updated = await authAPI.saveAvatar(selection)
      else if (photo && upload) {
        const file = new File(photo.uri)
        if (file.size > upload.max_bytes) { setError('uploadTooLarge'); return }
        updated = await authAPI.uploadAvatar(await file.arrayBuffer())
      } else return
      await onSaved(updated)
      onClose()
    } catch (failure) {
      const detail = isAxiosError<{ detail?: string }>(failure) ? failure.response?.data?.detail : undefined
      setError(avatarErrorKey(detail))
      if (detail === 'avatar_locked' || detail === 'avatar_upload_disabled') void refetch()
    } finally {
      working.current = false
      setBusy(undefined)
    }
  }

  function close() {
    if (!working.current) onClose()
  }

  return <Modal animationType="none" onRequestClose={close}>
    <SafeAreaView accessibilityViewIsModal style={[style.screen, { backgroundColor: colors.bg }]}>
      <View style={style.heading}><Title>{t('avatar.title')}</Title></View>
      <ScrollView style={style.scroll} contentContainerStyle={style.content}>
        <View style={[style.preview, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <ProfileAvatar user={{ username: user.username, ...preview }} size={76} photo={tab === 'upload' ? photo?.uri : undefined} decorative />
          <View style={style.previewName}><Muted>{t('avatar.preview')}</Muted><AppText>{user.username}</AppText></View>
        </View>
        <SegmentedTabs label={t('avatar.type')} value={tab}
          options={tabs.filter(item => item.value !== 'upload' || upload).map(item => ({
            value: item.value, label: t(`avatar.${item.key}`), disabled: !!busy,
          }))}
          onSelect={next => { setTab(next); setError(undefined) }} />
        {!data && (isError
          ? <ErrorNotice message={t('avatar.loadError')} retry={() => void refetch()} />
          : <Muted>{t('avatar.loading')}</Muted>)}
        {tab === 'initials' && <View style={style.options}>
          {data?.colors.map(value => <Button key={value} selected={availableColor === value} disabled={!!busy}
            title={t(`avatar.colors.${value}`, { defaultValue: t('avatar.customColor') })}
            onPress={() => { setColor(value); setError(undefined) }} />)}
        </View>}
        {tab === 'preset' && <View style={style.options}>
          {data?.presets.map(item => <Pressable key={item.code} accessibilityRole="button"
            accessibilityState={{ disabled: !item.unlocked || !!busy, selected: item.code === code }}
            accessibilityLabel={item.unlocked ? item.names[lang] : `${item.names[lang]}. ${t(`avatar.unlock.${item.unlock.kind}`)}`}
            disabled={!item.unlocked || !!busy} onPress={() => { setCode(item.code); setError(undefined) }}
            style={[style.preset, { borderColor: item.code === code ? colors.primary : colors.border, backgroundColor: item.code === code ? colors.accent : colors.card }]}>
            <ProfileAvatar user={{ avatar_type: 'preset', avatar_code: item.code, username: user.username }} size={44} decorative />
            <AppText>{item.names[lang]}</AppText>
            {!item.unlocked && <Muted>{t(`avatar.unlock.${item.unlock.kind}`)}</Muted>}
          </Pressable>)}
          {data?.presets.length === 0 && <Muted>{t('avatar.empty')}</Muted>}
        </View>}
        {tab === 'upload' && upload && <>
          <Button title={t(busy === 'choosing' ? 'avatar.loadingPhoto' : 'avatar.chooseFile')} disabled={!!busy} onPress={() => void pickPhoto()} />
          <Muted>{t('avatar.uploadHelp', { mb: upload.max_bytes / 1024 / 1024 })}</Muted>
        </>}
      </ScrollView>
      <View style={[style.footer, { borderColor: colors.border }]}>
        {error && <ErrorNotice message={t(`avatar.${error}`)} />}
        <View style={style.options}>
          <Button secondary title={t('avatar.cancel')} disabled={!!busy} onPress={close} />
          <Button variant="primary" title={t(busy === 'saving' ? 'avatar.saving' : 'avatar.save')}
            disabled={!!busy || (!selection && !(tab === 'upload' && upload && photo))} onPress={() => void save()} />
        </View>
      </View>
    </SafeAreaView>
  </Modal>
}

const style = StyleSheet.create({
  screen: { flex: 1 },
  heading: { paddingHorizontal: 16, paddingVertical: 12 },
  scroll: { flex: 1 },
  content: { gap: 12, paddingHorizontal: 16, paddingBottom: 16, width: '100%', maxWidth: 640, alignSelf: 'center' },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderWidth: 1, borderRadius: 16 },
  previewName: { flex: 1 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preset: { flexBasis: '46%', flexGrow: 1, minHeight: 94, padding: 8, gap: 4, borderRadius: 14, borderWidth: 1 },
  footer: { gap: 8, padding: 12, borderTopWidth: 1 },
})
