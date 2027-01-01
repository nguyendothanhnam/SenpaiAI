import { StyleSheet, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useTheme } from '../../theme/ThemeProvider'
import { AppText, Button } from '../ui'

export function AnswerChoices({ options, selected, disabled, onChoose }: {
  options: string[]; selected?: number | null; disabled: boolean; onChoose: (value: string, index: number) => void
}) {
  return <View style={layout.options}>{options.map((option, index) => <View key={option} style={layout.choice}>
    <Button style={layout.button} title={option} selected={selected === index} disabled={disabled}
      onPress={() => onChoose(option, index)} />
  </View>)}</View>
}

export function KanaLine({ text }: { text: string }) {
  return <AppText accessibilityLanguage="ja" style={layout.kana}>{text}</AppText>
}

export function KanaPad({ grid, active, disabled, select }: {
  grid: string[]; active?: string; disabled: boolean; select: (index: number) => void
}) {
  const { colors } = useTheme()
  return <View style={layout.kanaGrid}>
    {grid.map((kana, index) => <View key={kana} style={layout.kanaCell}>
      <Button title={kana} accessibilityLabel={kana} selected={active === kana} disabled={disabled}
        style={[layout.button, active === kana ? { borderColor: colors.primary, borderWidth: 3, opacity: 1 } : {}]}
        onPress={() => select(index)} />
    </View>)}
  </View>
}

export function StrokeDiagram({ viewBox, paths, size, label, dashedIndex, dashedPath }: {
  viewBox: string; paths: string[]; size: number; label?: string; dashedIndex?: number; dashedPath?: string
}) {
  const { colors } = useTheme()
  const stroke = (path: string, dashed: boolean, index: number) => <Path key={index} d={path} fill="none"
    stroke={colors.text} strokeWidth={dashed ? 1.8 : 3} strokeDasharray={dashed ? '3 5' : undefined}
    opacity={dashed ? .55 : 1} strokeLinecap="round" />
  return <Svg width={size} height={size} viewBox={viewBox} accessibilityLabel={label}>
    {paths.map((path, index) => stroke(path, index === dashedIndex, index))}
    {dashedPath && stroke(dashedPath, true, paths.length)}
  </Svg>
}

export function JapaneseWord({ word, reading }: { word: string; reading?: string }) {
  return <View><AppText accessibilityLanguage="ja" style={layout.word}>{word}</AppText>
    {!!reading && <AppText accessibilityLanguage="ja">{reading}</AppText>}
  </View>
}

const layout = StyleSheet.create({
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { flexBasis: '46%', flexGrow: 1, minWidth: 0 },
  button: { minHeight: 50 },
  kanaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  kanaCell: { flexBasis: '29%', flexGrow: 0 },
  kana: { fontSize: 26, lineHeight: 36, fontWeight: '600' },
  word: { fontSize: 30, lineHeight: 42, fontWeight: '700' },
})
