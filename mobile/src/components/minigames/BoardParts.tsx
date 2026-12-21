import { StyleSheet, View } from 'react-native'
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

export function JapaneseWord({ word, reading }: { word: string; reading?: string }) {
  return <View><AppText accessibilityLanguage="ja" style={layout.word}>{word}</AppText>
    {!!reading && <AppText accessibilityLanguage="ja">{reading}</AppText>}
  </View>
}

const layout = StyleSheet.create({
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { flexBasis: '46%', flexGrow: 1, minWidth: 0 },
  button: { minHeight: 50 },
  kana: { fontSize: 26, lineHeight: 36, fontWeight: '600' },
  word: { fontSize: 30, lineHeight: 42, fontWeight: '700' },
})
