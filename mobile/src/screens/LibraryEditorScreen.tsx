import { KeyboardInput as TextInput } from '../components/KeyboardLayout'
import { useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router'
import { useMutation, useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { libraryAPI, queryClient } from '../api/services'
import { useAuth } from '../auth/AuthProvider'
import { useTheme } from '../theme/ThemeProvider'
import { DOCUMENT_TYPES, JLPT_LEVELS, documentPayload, documentPermissions, emptyDocument, libraryLimitError, safeHttpUrl, validateDocument, type DocumentForm } from '../features/library/logic'
import { getErrorMessage } from '../utils/getErrorMessage'
import { AppText, Button, Card, ErrorNotice, Loading, Muted, Screen, Title, styles } from '../components/ui'
import { ChoiceSheet } from '../components/ChoiceSheet'
import { InfoBottomSheet } from '../components/InfoBottomSheet'
import { SegmentedTabs } from '../components/SelectionBar'

export function LibraryEditorScreen() {
  const { id: parameter } = useLocalSearchParams<{ id?: string }>()
  const id = parameter ? Number(parameter) : undefined
  const editing = id !== undefined
  const validId = id !== undefined && Number.isInteger(id) && id > 0
  const { user } = useAuth()
  const { colors } = useTheme()
  const { t, i18n } = useTranslation('common')
  const { t: mobile } = useTranslation('mobile')
  const [form, setForm] = useState<DocumentForm>(emptyDocument)
  const [initial, setInitial] = useState<DocumentForm>(emptyDocument)
  const [errors, setErrors] = useState<Partial<Record<keyof DocumentForm, string>>>({})
  const [picker, setPicker] = useState<'type' | 'level' | null>(null)
  const [allowLeave, setAllowLeave] = useState(false)
  const [entryMode, setEntryMode] = useState<'manual' | 'url'>('manual')
  const [extractionMode, setExtractionMode] = useState<'full' | 'selected'>('selected')
  const categories = useQuery(['library', user?.id, 'personal-tags'], () => libraryAPI.categories('mine'))
  const [imported, setImported] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const initialized = useRef<number | null>(null)
  const savingLock = useRef(false)
  const original = useQuery(['library', user?.id, 'original', id], () => libraryAPI.document(id!), { enabled: !!user && validId, retry: false })
  useEffect(() => {
    const document = original.data
    if (!document || initialized.current === document.id) return
    const values = { title: document.title, content: document.content, document_type: document.document_type, jlpt_level: document.jlpt_level ?? '', tags: document.tags.join(', '), source_url: document.source_url ?? '' }
    initialized.current = document.id
    setForm(values); setInitial(values)
  }, [original.data])
  const dirty = JSON.stringify(initial) !== JSON.stringify(form)
  const save = useMutation(async () => {
    if (editing) {
      if (!validId || !documentPermissions(await libraryAPI.document(id!)).edit) throw new Error('permission-denied')
      return libraryAPI.update(id!, documentPayload(form))
    }
    return libraryAPI.create(documentPayload(form))
  }, {
    retry: false,
    onSuccess: (document) => {
      setAllowLeave(true)
      disablePrevention()
      void queryClient.invalidateQueries(['library', user?.id])
      Alert.alert(t(document.indexing_warning ? 'library.indexingWarning' : editing ? 'library.documentUpdated' : 'library.documentAdded'))
      router.replace({ pathname: '/library-document/[id]', params: { id: String(document.id) } })
    },
    onError: (error) => {
      if (!editing && !(error as { response?: unknown })?.response) setUncertain(true)
    },
    onSettled: () => { savingLock.current = false },
  })
  const importedPage = useMutation((url: string) => libraryAPI.fetchUrl(url, form.document_type, extractionMode), {
    retry: false,
    onSuccess: (page) => {
      setForm((current) => ({ ...current, title: current.title.trim() ? current.title : page.title, content: page.content }))
      setImported(true)
      setErrors({})
      setEntryMode('manual')
    },
  })
  const disablePrevention = usePreventRemove(!!user && (dirty || save.isLoading || importedPage.isLoading) && !allowLeave, ({ repeat }) => {
    if (save.isLoading || importedPage.isLoading) { Alert.alert(t(save.isLoading ? 'library.saving' : 'library.fetching')); return }
    Alert.alert(mobile('phase1.library.unsavedTitle'), mobile('phase1.library.unsavedHint'), [
      { text: mobile('phase1.library.keepEditing'), style: 'cancel' }, { text: mobile('phase1.library.discard'), style: 'destructive', onPress: () => { setAllowLeave(true); repeat() } },
    ])
  })
  if (editing && original.isLoading) return <Loading />
  if (editing && (original.isError || !validId || !original.data || !documentPermissions(original.data).edit)) return <Screen><ErrorNotice message={original.isError ? getErrorMessage(original.error, i18n) : mobile('phase1.library.permissionDenied')} /><Button title={t('library.close')} onPress={() => router.back()} /></Screen>
  const busy = save.isLoading || importedPage.isLoading
  const change = (key: keyof DocumentForm, value: string) => { setForm((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: undefined })) }
  const importUrl = () => {
    if (!safeHttpUrl(form.source_url.trim())) { setErrors((current) => ({ ...current, source_url: 'common:library.validation.sourceUrlInvalid' })); return }
    const run = () => importedPage.mutate(form.source_url.trim())
    if (form.content.trim()) Alert.alert(mobile('phase1.library.importConfirmTitle'), t('library.replaceContentConfirm'), [{ text: t('library.cancel'), style: 'cancel' }, { text: mobile('phase1.library.importConfirmAction'), onPress: run }])
    else run()
  }
  const submit = () => {
    if (savingLock.current || busy || uncertain) return
    const nextErrors = validateDocument(form)
    setErrors(nextErrors)
    if (nextErrors.source_url) setEntryMode('url')
    if (Object.keys(nextErrors).length) return
    savingLock.current = true
    save.mutate()
  }
  const letters = Array.from(form.content).filter(char => /\p{L}/u.test(char))
  const japanese = letters.filter(char => /[\u3040-\u30ff\u3400-\u9fff]/u.test(char)).length
  const vietnamese = letters.filter(char => /[a-zA-ZÀ-ỹĐđ]/u.test(char)).length
  const levelHint = form.content.match(/\bN[1-5]\b/i)?.[0]?.toUpperCase()
  const labels = { title: 'library.fields.title', tags: 'library.fields.tags', source_url: 'library.fields.sourceUrl', content: 'library.fields.content' }
  const renderField = (field: keyof typeof labels) => <View style={{ gap: 8 }}>
    <AppText>{t(labels[field])}</AppText>
    <TextInput accessibilityLabel={t(labels[field])} value={form[field]} onChangeText={(value) => change(field, value)}
      maxLength={field === 'content' ? 50000 : undefined} editable={!busy && !uncertain} multiline={field === 'content'}
      scrollEnabled={field === 'content'} textAlignVertical="top" autoCapitalize={field === 'source_url' ? 'none' : 'sentences'}
      autoCorrect={false} keyboardType={field === 'source_url' ? 'url' : 'default'}
      style={[styles.field, { color: colors.text, backgroundColor: colors.bgElevated, borderColor: colors.border }, field === 'content' && { height: 220, lineHeight: 26 }]} />
    {errors[field] && <AppText accessibilityRole="alert">{i18n.t(errors[field]!)}</AppText>}
  </View>
  const title = t(editing ? 'library.editDocument' : 'library.addNewDocument')
  const tags = (categories.data?.personal_tags || []).filter(tag => !form.tags.split(',').map(value => value.trim()).includes(tag)).slice(0, 8)
  return <Screen>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1 }}><Title>{title}</Title></View>
      <InfoBottomSheet title={title}>
        <AppText>{editing ? mobile('phase1.library.originalEditing') : mobile('phase1.library.privacyNotice')}</AppText>
        <AppText>{t('library.workspace.tagLimits')}</AppText>
        <AppText>{t('library.workspace.previewHint')}</AppText>
        <AppText>{t('library.copyrightNotice')}</AppText>
      </InfoBottomSheet>
    </View>
    <SegmentedTabs label={title} value={entryMode} onSelect={setEntryMode} options={[
      { value: 'manual', label: mobile('phase1.library.entryManual'), disabled: busy || uncertain },
      { value: 'url', label: mobile('phase1.library.entryUrl'), disabled: busy || uncertain },
    ]} />
    <Card>
      <View style={styles.row}>
        <Button secondary disabled={busy || uncertain} title={t(`library.documentTypes.${form.document_type}`, { defaultValue: form.document_type })} onPress={() => setPicker('type')} />
        {entryMode === 'manual' && <Button secondary disabled={busy || uncertain} title={form.jlpt_level || t('library.noLevel')} onPress={() => setPicker('level')} />}
      </View>
      {entryMode === 'url' ? <>
        {renderField('source_url')}
        <View style={styles.row}>
          <Button secondary selected={extractionMode === 'selected'} disabled={busy} title={t('library.workspace.extractSelected')} onPress={() => setExtractionMode('selected')} />
          <Button secondary selected={extractionMode === 'full'} disabled={busy} title={t('library.workspace.extractFull')} onPress={() => setExtractionMode('full')} />
        </View>
        {importedPage.isError && <ErrorNotice message={getErrorMessage(importedPage.error, i18n)} />}
        <Button variant="primary" title={t(importedPage.isLoading ? 'library.fetching' : 'library.fetchFromUrl')} disabled={busy || uncertain} onPress={importUrl} />
      </> : <>
        {imported && <Muted>{mobile('phase1.library.importPreview')}</Muted>}
        {renderField('title')}
        {renderField('tags')}
        {!!tags.length && <View style={styles.row}>{tags.map(tag => <Button key={tag} secondary disabled={busy || uncertain} title={tag} onPress={() => change('tags', [form.tags.trim(), tag].filter(Boolean).join(', '))} />)}</View>}
        {renderField('content')}
        <Muted>{t('library.contentLimitCount', { count: form.content.length, limit: 50000 })}</Muted>
        {!!form.content.trim() && <Muted>{t('library.languageEstimate', { japanese: letters.length ? Math.round(japanese * 100 / letters.length) : 0, vietnamese: letters.length ? Math.round(vietnamese * 100 / letters.length) : 0 })}</Muted>}
        {!!form.content.trim() && <Muted>{t('library.suggestion', { type: t(japanese ? 'library.documentTypes.vocabulary' : 'library.documentTypes.lesson'), level: levelHint || t('library.noLevel') })}</Muted>}
        {save.isError && <ErrorNotice message={uncertain ? mobile('phase1.library.saveUncertain') : (save.error as Error)?.message === 'permission-denied' ? mobile('phase1.library.permissionDenied') : libraryLimitError(save.error) ? t('library.limitError') : getErrorMessage(save.error, i18n)} />}
        {uncertain ? <Button variant="primary" title={mobile('phase1.library.checkList')} onPress={() => { setAllowLeave(true); disablePrevention(); router.replace('/(tabs)/library') }} /> : <Button variant="primary" title={t(save.isLoading ? 'library.saving' : editing ? 'library.saveChanges' : 'library.addDocument')} disabled={busy} onPress={submit} />}
      </>}
      <Button variant="text" title={t('library.cancel')} disabled={busy} onPress={() => router.back()} />
    </Card>
    <ChoiceSheet title={t(picker === 'type' ? 'library.fields.documentType' : 'library.fields.jlptLevel')} visible={picker !== null} value={picker === 'type' ? form.document_type : form.jlpt_level} options={picker === 'type' ? DOCUMENT_TYPES.map((value) => ({ value, label: t(`library.documentTypes.${value}`) })) : [{ value: '', label: t('library.noLevel') }, ...JLPT_LEVELS.map((value) => ({ value, label: value }))]} onClose={() => setPicker(null)} onSelect={(value) => change(picker === 'type' ? 'document_type' : 'jlpt_level', value)} />
  </Screen>
}
