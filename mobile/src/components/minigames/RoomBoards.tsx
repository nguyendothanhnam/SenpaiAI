import { useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { Animated, Pressable, StyleSheet, View, type TextInputProps } from 'react-native'
import { useTranslation } from 'react-i18next'
import { roomSeconds, type RoomAnswer, type RoomSnapshot } from '@games/room'
import { roomBuildAnswer, workshopAttempts } from '@games/room-play'
import { memoryDisplayMs } from '@games/memory'
import { roomQuestionView } from '../../features/minigames/roomClient'
import { memoryCue } from '../../features/minigames/roomPhaseA'
import { useTheme } from '../../theme/ThemeProvider'
import { KeyboardInput } from '../KeyboardLayout'
import { AppText, Button, Card, Muted } from '../ui'
import { AnswerChoices, JapaneseWord, KanaLine, KanaPad, StrokeDiagram } from './BoardParts'
import { BattleCombo, BattleRound, SearchRound, type ArenaError } from './RoomArenaBoards'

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

function WorkshopRound({ question, disabled, submit }: {
  question: PublicQuestion; disabled: boolean; submit: (answer: RoomAnswer) => boolean | void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [picked, pick] = useState<number[]>([])
  const tiles = question.cards ?? []
  const answer = roomBuildAnswer('workshop', question, picked)
  const full = picked.length >= (question.answer_length ?? 0)
  return <View style={layout.stack}>
    <AppText accessibilityLanguage="vi">{question.prompt}</AppText>
    <View style={layout.tray} accessibilityLabel={t('wordTray')}>
      {picked.length ? <KanaLine text={picked.map(index => tiles[index]).join(' ')} /> : <Muted>{t('emptySelection')}</Muted>}
    </View>
    <View style={layout.tiles}>{tiles.map((tile, index) => <Button key={index} title={tile}
      disabled={disabled || full || picked.includes(index)}
      onPress={() => pick(current => current.includes(index) || current.length >= (question.answer_length ?? 0)
        ? current : [...current, index])} />)}</View>
    <View style={layout.tiles}>
      <Button title={t('undoTile')} disabled={disabled || !picked.length} onPress={() => pick(picked.slice(0, -1))} />
      <Button title={t('clearTiles')} disabled={disabled || !picked.length} onPress={() => pick([])} />
      <Button title={t('submit')} variant="primary" disabled={disabled || !answer}
        onPress={() => { if (answer && submit(answer) !== false) pick([]) }} />
    </View>
  </View>
}

function MemoryRound({ question, showing, input, foreground, deadline, slotMs, serverNow, estimateServerNow, submit }: {
  question: PublicQuestion; showing: boolean; input: boolean; foreground: boolean; deadline: number | null; slotMs: number
  serverNow: number; estimateServerNow?: () => number; submit: (answer: RoomAnswer) => boolean | void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [picked, pick] = useState<number[]>([])
  const [cue, setCue] = useState<ReturnType<typeof memoryCue>>({})
  const sent = useRef(false)
  const sequence = question.sequence
  useEffect(() => {
    setCue({})
    if (!foreground || !showing || !sequence || deadline === null) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => {
      const next = memoryCue(sequence, deadline, Math.max(serverNow, estimateServerNow?.() ?? serverNow), slotMs)
      setCue(next)
      if (next.delay !== undefined && estimateServerNow) timer = setTimeout(update, Math.ceil(next.delay) + 1)
    }
    update()
    return () => { if (timer !== undefined) clearTimeout(timer) }
  }, [deadline, estimateServerNow, foreground, sequence, serverNow, showing, slotMs])
  useEffect(() => {
    if (!input || sent.current) return
    const answer = roomBuildAnswer('memory', question, picked)
    if (answer && submit(answer) !== false) sent.current = true
  }, [input, picked, question, submit])
  const grid = question.memory_grid ?? []
  const active = foreground && showing && sequence ? cue.kana : undefined
  const complete = picked.length >= (question.answer_length ?? 0)
  return <View style={layout.stack}>
    {active && <AppText accessibilityLiveRegion="polite">{t('memoryCue', { kana: active, position: cue.position })}</AppText>}
    {!showing && !!picked.length && <KanaLine text={picked.map(index => grid[index]).join(' ')} />}
    {!showing && <Muted>{t('memoryEntry', { entered: picked.length, length: question.answer_length ?? 0 })}</Muted>}
    <KanaPad grid={grid} active={active} disabled={!input || complete} select={index => {
      if (input) pick(current => current.length < (question.answer_length ?? 0) ? [...current, index] : current)
    }} />
  </View>
}

function MissingRound({ stroke, selected, correct, disabled, choose }: {
  stroke: NonNullable<PublicQuestion['stroke']>; selected: number | null; correct?: number; disabled: boolean; choose: (index: number) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { colors } = useTheme()
  return <View style={layout.stack}>
    <View style={[layout.glyphFrame, { borderColor: colors.border }]}>
      <StrokeDiagram size={146} viewBox={stroke.view_box} label={t('missingGlyph')} paths={stroke.paths}
        dashedPath={correct === undefined ? undefined : stroke.choices[correct]} />
    </View>
    <View style={layout.tiles}>{stroke.choices.map((path, index) => {
      const marked = (correct ?? selected) === index
      const locked = disabled || selected !== null
      const label = t('strokeOption', { index: index + 1 })
      return <Pressable key={index} accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ selected: marked, disabled: locked }} disabled={locked} onPress={() => choose(index)}
        style={[layout.strokeChoice, { backgroundColor: marked ? colors.accent : colors.bgElevated,
          borderColor: marked ? colors.primary : colors.border }]}>
        <StrokeDiagram size={64} viewBox={stroke.view_box} paths={[path]} />
        <AppText>{label}</AppText>
      </Pressable>
    })}</View>
    {correct !== undefined && <Muted>{t('strokeCorrect', { index: correct + 1 })}</Muted>}
    {correct === undefined && selected !== null && <Muted>{t('submitted')}</Muted>}
  </View>
}

export function RoomRound({ room, serverNow, estimateServerNow, foreground = true, disabled, motion, selected, firstCorrect, choose, submit, submitTiles,
  arenaError, pending = false, lockScroll }: {
  room: RoomSnapshot; serverNow: number; estimateServerNow?: () => number; foreground?: boolean; disabled: boolean; motion: boolean
  selected: number | null; firstCorrect?: number; choose: (index: number) => void
  submit: (text: string) => void; submitTiles: (answer: RoomAnswer) => boolean | void
  arenaError?: ArenaError; pending?: boolean; lockScroll?: (locked: boolean) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const { colors } = useTheme()
  const view = roomQuestionView(room, serverNow)
  const leader = view?.revealed?.firstCorrect ?? firstCorrect
  const self = room.players.find(player => player.you)
  const ownSeat = self?.seat
  const blocked = disabled || room.phase !== 'question'
    || (room.deadline_ms !== null && serverNow >= room.deadline_ms + (room.settings?.grace_ms ?? 0))
  return <Card style={layout.stack}>
    <AppText accessibilityRole="header" accessibilityLiveRegion="polite">{room.phase === 'question' && room.game
      ? t(`play.${room.game}`) : t(`phase.${room.phase}`)}</AppText>
    <AppText style={layout.timer}>{t('seconds', { count: roomSeconds(room, serverNow) })}</AppText>
    {(view?.question.search || view?.question.battle) && (pending || arenaError || view.question.feedback) &&
      <AppText accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>{t(pending ? 'arenaWaiting'
        : arenaError ?? (view.question.feedback === 'correct' ? 'arenaCorrect' : view.question.battle ? 'wrongPair' : 'wrongPath'))}</AppText>}
    {view && <RoundTransition key={`${room.match}:${view.question.number}`} enabled={motion}>
      <Muted>{t('round', { number: view.question.number, total: room.rounds })}</Muted>
      {view.question.search ? <SearchRound room={room} board={view.question.search} disabled={blocked || pending}
        pending={pending} error={arenaError} lockScroll={lockScroll}
        attempts={view.question.attempts ?? 0} feedback={view.question.feedback} submit={submitTiles} />
        : view.question.battle ? <View style={layout.stack}>
          {self?.hp === 0 && <Muted>{t('eliminated')}</Muted>}
          {room.phase === 'question' && self?.hp !== 0 && <BattleCombo combo={self?.combo ?? 0} motion={motion} />}
          <BattleRound room={room} board={view.question.battle} motion={motion}
            disabled={blocked || pending || self?.hp === 0 || serverNow < (self?.cooldown_until_ms ?? 0)} submit={submitTiles} />
        </View>
        : room.game === 'cipher' ? <KanaRaceBoard question={view.question} disabled={blocked} submit={submit} />
        : room.game === 'shiritori' ? <ShiritoriDuelBoard question={view.question} ownSeat={ownSeat}
          opponent={room.players.find(player => player.seat === view.question.turn_seat)?.name ?? undefined}
          disabled={blocked} submit={submit} />
          : view.question.stroke ? <MissingRound stroke={view.question.stroke} selected={selected}
            correct={view.revealed?.correct} disabled={blocked} choose={choose} />
          : room.game === 'memory' ? <View style={layout.stack}>
            {view.question.eliminated && <Muted>{t('eliminated')}</Muted>}
            {room.phase === 'question' && !!view.question.attempts ? <Muted>{t('submitted')}</Muted>
              : (room.phase === 'question' || room.phase === 'showing') && !view.question.eliminated &&
                <MemoryRound question={view.question} showing={room.phase === 'showing'} foreground={foreground}
                  input={!blocked && foreground} deadline={room.deadline_ms}
                  slotMs={memoryDisplayMs(room.level ?? 'N5', room.settings?.difficulty ?? 'normal')}
                  serverNow={serverNow} estimateServerNow={estimateServerNow} submit={submitTiles} />}
          </View>
          : room.game === 'workshop' ? <View style={layout.stack}>
            {room.phase === 'question' ? <>
              <WorkshopRound question={view.question} disabled={blocked || (view.question.attempts ?? 0) >= workshopAttempts}
                submit={submitTiles} />
              <Muted>{t('attempts', { count: Math.max(0, workshopAttempts - (view.question.attempts ?? 0)) })}</Muted>
            </> : <AppText accessibilityLanguage="vi">{view.question.prompt}</AppText>}
          </View>
          : <KanjiRaceBoard question={view.question} selected={selected} disabled={blocked || selected !== null} choose={choose} />}
      {!!view.revealed?.answer && <AppText accessibilityLiveRegion="polite">{t('correctReading')}{' '}
        <AppText accessibilityLanguage={room.mode === 'meaning' ? 'vi' : 'ja'} style={layout.answer}>{view.revealed.answer}</AppText>
      </AppText>}
      {!!view.revealed?.verdict && <AppText accessibilityRole="alert">{m(`verdict.${view.revealed.verdict}`)}</AppText>}
      {view.revealed && leader !== undefined && <AppText accessibilityLiveRegion="polite">{m('firstCorrect', {
        name: room.players.find(player => player.seat === leader)?.name || t('player', { number: leader }),
      })}</AppText>}
    </RoundTransition>}
  </Card>
}

const layout = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  glyphFrame: { alignSelf: 'center', borderStyle: 'dashed', borderWidth: 1, borderRadius: 14, padding: 6 },
  strokeChoice: { width: '47%', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 10, padding: 6 },
  tray: { minHeight: 44, justifyContent: 'center' },
  stack: { gap: 10 },
  timer: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  answer: { fontWeight: '700' },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 17 },
})
