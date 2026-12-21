import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { roomAvatarPhoto, roomGames, roomStandings, type RoomSnapshot } from '@games/room'
import { LEVELS } from '@games/types'
import { availableRoomLevel, firstCorrectSeat, type RoomSettings } from '../../features/minigames/roomClient'
import { useTheme } from '../../theme/ThemeProvider'
import ProfileAvatar from '../ProfileAvatar'
import { AppText, Button, Card, IconButton, Muted } from '../ui'

export function RoomSetup({ settings, ceiling, disabled, change, create }: {
  settings: RoomSettings; ceiling?: string; disabled: boolean; change: (settings: RoomSettings) => void; create: () => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  return <Card style={layout.stack}>
    <AppText accessibilityRole="header" style={layout.heading}>{t('create')}</AppText>
    <AppText>{t('gameLabel')}</AppText>
    <View style={layout.row}>{roomGames.map(game => <Button key={game} title={t(`games.${game}`)}
      selected={game === settings.game} disabled={disabled} onPress={() => change({ ...settings, game })} />)}</View>
    <AppText>{t('levelLabel')}</AppText>
    <View style={layout.row}>{LEVELS.map(level => {
      const allowed = availableRoomLevel(level, ceiling)
      return <Button key={level} title={level} disabled={!allowed || disabled} selected={level === settings.level}
        icon={allowed ? undefined : 'lock-closed-outline'} accessibilityLabel={allowed ? level : m('lockedLevel', { level })}
        onPress={() => change({ ...settings, level })} />
    })}</View>
    {settings.game === 'falling' && <View style={layout.row}>
      <Button title={t('reading')} disabled={disabled} selected={!settings.meaning} onPress={() => change({ ...settings, meaning: false })} />
      <Button title={t('meaning')} disabled={disabled} selected={settings.meaning} onPress={() => change({ ...settings, meaning: true })} />
    </View>}
    <Stepper label={m(settings.game === 'shiritori' ? 'turnPairs' : 'roundCount')} value={settings.rounds} min={1} max={10}
      disabled={disabled} change={rounds => change({ ...settings, rounds })} />
    <Stepper label={m(settings.game === 'shiritori' ? 'secondsPerTurn' : 'secondsPerRound')} value={settings.seconds} min={5} max={120} step={5}
      disabled={disabled} change={seconds => change({ ...settings, seconds })} />
    <Stepper label={m('maxPlayers')} value={settings.game === 'shiritori' ? 2 : settings.max_players} min={2} max={8}
      disabled={disabled || settings.game === 'shiritori'} change={max_players => change({ ...settings, max_players })} />
    <Button title={t('create')} icon="people-outline" variant="primary" disabled={disabled} onPress={create} />
  </Card>
}

function Stepper({ label, value, min, max, step = 1, disabled, change }: {
  label: string; value: number; min: number; max: number; step?: number; disabled: boolean; change: (value: number) => void
}) {
  const { t } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  return <View style={[layout.row, layout.setting]}>
    <AppText style={layout.settingLabel}>{label}</AppText>
    <View style={layout.row}>
      <IconButton icon="remove" label={t('decrease', { label })} disabled={disabled || value <= min}
        onPress={() => change(Math.max(min, value - step))} />
      <AppText style={layout.number} accessibilityLiveRegion="polite">{value}</AppText>
      <IconButton icon="add" label={t('increase', { label })} disabled={disabled || value >= max}
        onPress={() => change(Math.min(max, value + step))} />
    </View>
  </View>
}

export function RoomCodeCard({ code, copy, share }: { code: string; copy: () => void; share: () => void }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const { colors } = useTheme()
  return <Card style={layout.stack}>
    <Muted>{t('codeLabel')}</Muted>
    <AppText accessibilityRole="header" accessibilityLabel={t('roomCode', { code })}
      selectable style={[layout.code, { color: colors.text }]}>{code}</AppText>
    <View style={layout.row}>
      <Button title={m('copy')} icon="copy-outline" onPress={copy} />
      <Button title={m('share')} icon="share-social-outline" onPress={share} />
    </View>
  </Card>
}

export function RoomRoster({ room, kick, disabled }: { room: RoomSnapshot; kick: (seat: number, name: string) => void; disabled: boolean }) {
  const { colors } = useTheme()
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const canKick = !!room.game && (room.phase === 'lobby' || room.phase === 'finished')
    && room.players.some(player => player.you && player.seat === room.host)
  return <Card style={layout.stack}>
    <AppText accessibilityRole="header" style={layout.heading}>{t(room.phase === 'finished' ? 'results' : 'players')}</AppText>
    {roomStandings(room.players).map(player => {
      const name = player.name || t('player', { number: player.seat })
      return <View key={player.seat} style={[layout.player, { borderColor: colors.border }]}>
        <ProfileAvatar size={36} decorative photo={roomAvatarPhoto(player.avatar)}
          user={{ username: name, avatar_type: player.avatar?.type, avatar_code: player.avatar?.code, avatar_color: player.avatar?.color }} />
        <View style={layout.identity}>
          <AppText style={layout.name}>{name}{player.you ? ` · ${t('you')}` : ''}</AppText>
          <View style={layout.tags}>
            {room.host === player.seat && <Muted>{t('host')}</Muted>}
            <Muted>{player.left ? t('left') : m('inRoom')}</Muted>
            {room.phase === 'lobby' && room.game && !player.left && <Muted>{player.ready ? t('readyStatus') : m('notReady')}</Muted>}
          </View>
        </View>
        {room.phase !== 'lobby' && <AppText>{room.phase === 'finished' ? t('rankScore', player) : t('score', player)}</AppText>}
        {canKick && !player.you && !player.left && <IconButton icon="person-remove-outline" label={m('kickPlayer', { name })}
          disabled={disabled} onPress={() => kick(player.seat, name)} />}
      </View>
    })}
  </Card>
}

export function RoomResults({ room, rematch, disabled }: { room: RoomSnapshot; rematch: () => void; disabled: boolean }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  if (room.phase !== 'finished') return null
  const self = room.players.find(player => player.you)
  const playerName = (seat?: number) => room.players.find(player => player.seat === seat)?.name || t('player', { number: seat })
  const last = room.results?.at(-1)

  return <Card style={layout.stack}>
    <Muted>{m('noGold')}</Muted>
    {room.winner != null && <AppText>{m('winner', { name: playerName(room.winner) })}</AppText>}
    {room.finish_reason && <Muted>{m(`finish.${room.finish_reason}`)}</Muted>}
    {!!last?.verdict && <AppText accessibilityRole="alert">{m(`verdict.${last.verdict}`)}</AppText>}
    <AppText accessibilityRole="header" style={layout.heading}>{m('yourStats')}</AppText>
    {self?.correct_count !== undefined && <AppText>{t('correctCount', { count: self.correct_count })}</AppText>}
    {self?.average_ms != null && <AppText>{t('averageMs', { value: self.average_ms })}</AppText>}
    {!!room.results?.length && <AppText accessibilityRole="header" style={layout.heading}>{m('roundScores')}</AppText>}
    {room.results?.map(round => {
      const first = firstCorrectSeat(room, round.number)
      return <View key={round.number} style={layout.round}>
        <AppText style={layout.name}>{m('roundHeading', { number: round.number, prompt: round.prompt })}</AppText>
        {first !== undefined && <Muted>{m('firstCorrect', { name: playerName(first) })}</Muted>}
        {room.players.map(player => {
          const result = round.answers.find(answer => answer.seat === player.seat)
          return <AppText key={player.seat}>{result ? m('playerRoundScore', { name: playerName(player.seat), score: result.score })
            : m('noAttempt', { name: playerName(player.seat) })}</AppText>
        })}
      </View>
    })}
    {self?.seat === room.host && room.game && <Button title={t('rematch')} disabled={disabled} variant="primary" onPress={rematch} />}
  </Card>
}

const layout = StyleSheet.create({
  stack: { gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  setting: { justifyContent: 'space-between' },
  settingLabel: { flexShrink: 1 },
  number: { minWidth: 32, textAlign: 'center', fontVariant: ['tabular-nums'] },
  code: { fontSize: 36, lineHeight: 48, letterSpacing: 3, fontWeight: '800', fontVariant: ['tabular-nums'] },
  heading: { fontSize: 18, fontWeight: '700' },
  name: { fontWeight: '700' },
  player: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  identity: { flexGrow: 1, flexShrink: 1, minWidth: 96 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
  round: { gap: 4, marginBottom: 6 },
})
