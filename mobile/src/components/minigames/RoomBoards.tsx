import { useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { Animated, StyleSheet, View, type TextInputProps } from 'react-native'
import { useTranslation } from 'react-i18next'
import { roomSeconds, type RoomSnapshot } from '@games/room'
import { roomQuestionView } from '../../features/minigames/roomClient'
import { useTheme } from '../../theme/ThemeProvider'
import { KeyboardInput } from '../KeyboardLayout'
import { AppText, Button, Card, Muted } from '../ui'
import { AnswerChoices, JapaneseWord, KanaLine } from './BoardParts'

export function RoomInput({ label, ...props }: TextInputProps & { label: string }) {
  const { colors } = useTheme()
  return <KeyboardInput
    accessibilityLabel={label} placeholder={label} autoCorrect={false}
    placeholderTextColor={colors.textMuted} {...props}
    style={[layout.input, { backgroundColor: colors.bgElevated, borderColor: colors.border, color: colors.text }, props.style]}
  />
}

type PublicQuestion = NonNullable<ReturnType<typeof roomQuestionView>>['question']

export function KanjiRaceBoard({ question, selected, disabled, choose }: {
  question: PublicQuestion; selected: number | null; disabled: boolean; choose: (index: number) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  return <View style={layout.stack}>
    <JapaneseWord word={question.prompt} />
    <AnswerChoices options={question.options} selected={selected} disabled={disabled} onChoose={(_, index) => choose(index)} />
    {selected !== null && <AppText accessibilityLiveRegion="polite">{t('submitted')}</AppText>}
  </View>
}

function WordAnswer({ disabled, submit }: { disabled: boolean; submit: (text: string) => void }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [text, setText] = useState('')
  const send = () => {
    if (disabled || !text.trim()) return
    submit(text.trim())
    setText('')
  }
  return <View style={layout.stack}>
    <RoomInput label={t('answerLabel')} value={text} onChangeText={setText} editable={!disabled}
      onSubmitEditing={send} autoCapitalize="none" keyboardType="default" returnKeyType="send" maxLength={40} />
    <Button title={t('submit')} variant="primary" disabled={disabled || !text.trim()} onPress={send} />
  </View>
}

export function KanaRaceBoard({ question, disabled, submit }: {
  question: PublicQuestion; disabled: boolean; submit: (text: string) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const attempts = question.attempts ?? 0
  return <View style={layout.stack}>
    <KanaLine text={Array.from(question.prompt).join(' ')} />
    {!!question.clue && <AppText accessibilityLanguage="vi">{question.clue}</AppText>}
    {question.hints?.map(hint => <Muted key={hint.index}>{t('kanaHint', { position: hint.index + 1, kana: hint.kana })}</Muted>)}
    <Muted>{m('attempts', { count: Math.max(0, 3 - attempts) })}</Muted>
    <WordAnswer disabled={disabled || attempts >= 3} submit={submit} />
  </View>
}

export function ShiritoriDuelBoard({ question, ownSeat, opponent, disabled, submit }: {
  question: PublicQuestion; ownSeat?: number; opponent?: string; disabled: boolean; submit: (text: string) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const yourTurn = ownSeat === question.turn_seat
  return <View style={layout.stack}>
    <JapaneseWord word={question.prompt} reading={question.reading} />
    <AppText accessibilityLiveRegion="polite">{yourTurn ? t('yourTurn', { kana: question.required })
      : opponent ? m('turnOf', { name: opponent, kana: question.required }) : t('opponentTurn', { kana: question.required })}</AppText>
    {yourTurn && <WordAnswer disabled={disabled || !!question.attempts} submit={submit} />}
  </View>
}

function RoundTransition({ enabled, children }: PropsWithChildren<{ enabled: boolean }>) {
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!enabled) { opacity.setValue(1); return }
    opacity.setValue(.72)
    const animation = Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [enabled, opacity])
  return <Animated.View style={[layout.stack, { opacity }]}>{children}</Animated.View>
}

export function RoomRound({ room, serverNow, disabled, motion, selected, firstCorrect, choose, submit }: {
  room: RoomSnapshot; serverNow: number; disabled: boolean; motion: boolean
  selected: number | null; firstCorrect?: number; choose: (index: number) => void; submit: (text: string) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const view = roomQuestionView(room)
  const ownSeat = room.players.find(player => player.you)?.seat
  const blocked = disabled || room.phase !== 'question'
    || (room.deadline_ms !== null && serverNow >= room.deadline_ms + (room.settings?.grace_ms ?? 0))
  return <Card style={layout.stack}>
    <AppText accessibilityRole="header" accessibilityLiveRegion="polite">{room.phase === 'question' && room.game
      ? t(`play.${room.game}`) : t(`phase.${room.phase}`)}</AppText>
    <AppText style={layout.timer}>{t('seconds', { count: roomSeconds(room, serverNow) })}</AppText>
    {view && <RoundTransition key={`${room.match}:${view.question.number}`} enabled={motion}>
      <Muted>{t('round', { number: view.question.number, total: room.rounds })}</Muted>
      {room.game === 'cipher' ? <KanaRaceBoard question={view.question} disabled={blocked} submit={submit} />
        : room.game === 'shiritori' ? <ShiritoriDuelBoard question={view.question} ownSeat={ownSeat}
          opponent={room.players.find(player => player.seat === view.question.turn_seat)?.name ?? undefined}
          disabled={blocked} submit={submit} />
          : <KanjiRaceBoard question={view.question} selected={selected} disabled={blocked || selected !== null} choose={choose} />}
      {!!view.revealed?.answer && <AppText accessibilityLiveRegion="polite">{t('correctReading')}{' '}
        <AppText accessibilityLanguage={room.mode === 'meaning' ? 'vi' : 'ja'} style={layout.answer}>{view.revealed.answer}</AppText>
      </AppText>}
      {!!view.revealed?.verdict && <AppText accessibilityRole="alert">{m(`verdict.${view.revealed.verdict}`)}</AppText>}
      {view.revealed && firstCorrect !== undefined && <AppText accessibilityLiveRegion="polite">{m('firstCorrect', {
        name: room.players.find(player => player.seat === firstCorrect)?.name || t('player', { number: firstCorrect }),
      })}</AppText>}
    </RoundTransition>}
  </Card>
}

const layout = StyleSheet.create({
  stack: { gap: 10 },
  timer: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  answer: { fontWeight: '700' },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 17 },
})
