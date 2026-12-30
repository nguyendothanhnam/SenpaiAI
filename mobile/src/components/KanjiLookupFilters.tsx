import { View, ScrollView } from 'react-native'
import { useState } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { KeyboardInput } from './KeyboardLayout'
import { AppText, Button, Muted, styles } from './ui'
import { useTheme } from '../theme/ThemeProvider'
import { kanjiAPI } from '../api/phase3'

export type LookupFilters = { search_mode?: string; stroke_count?: number; component?: string }
export function KanjiLookupFilters({ value, onChange, drawing = false }: { value: LookupFilters; onChange: (next: LookupFilters)=>void; drawing?: boolean }) {
  const { t } = useTranslation('common'), { colors } = useTheme()
  const [visible,setVisible] = useState(40)
  const components = useQuery('kanji-lookup-filters',kanjiAPI.filters,{enabled:!drawing})
  return <View style={{gap:8}}>
    {!drawing&&<><AppText>{t('kanjiSearch.mode')}</AppText><View style={styles.row}>{['meaning','reading','all'].map(mode=><Button key={mode} secondary={value.search_mode!==mode} title={t(`kanjiSearch.${mode}`)} onPress={()=>onChange({...value,search_mode:mode})} />)}</View></>}
    <AppText>{t('kanjiSearch.strokes')}</AppText><KeyboardInput accessibilityLabel={t('kanjiSearch.strokes')} keyboardType="number-pad" maxLength={2} value={value.stroke_count?.toString()||''} onChangeText={text=>{const count=Number(text.replace(/\D/g,''));onChange({...value,stroke_count:count>0?Math.min(count,50):undefined})}} style={[styles.field,{color:colors.text,borderColor:colors.border,backgroundColor:colors.card}]} />
    {!drawing&&<><Muted>{t('kanjiSearch.componentHint')}</Muted><ScrollView style={{maxHeight:160}} nestedScrollEnabled><View style={styles.row}><Button secondary={!!value.component} title={t('kanjiSearch.any')} onPress={()=>onChange({...value,component:undefined})} />{components.data?.components.slice(0,visible).map(item=><Button key={item.value} secondary={value.component!==item.value} title={`${item.value} · ${item.count}`} onPress={()=>onChange({...value,component:value.component===item.value?undefined:item.value})} />)}</View>{(components.data?.components.length||0)>visible&&<Button secondary title={t('phase2.loadMore',{ns:'mobile'})} onPress={()=>setVisible(n=>n+40)} />}</ScrollView>{components.isError&&<Muted>{t('kanjiSearch.error')}</Muted>}<Muted>KanjiVG · CC BY-SA 3.0</Muted></>}
  </View>
}
