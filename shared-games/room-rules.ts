import { allowedLevels } from './level-policy'
import { firstKana, lastKana } from './shiritori'
import type { Level } from './types'

/** The room uses the solo game score plus a bonus for server arrival order. */
export const roomRacePoints = (base: number, position: number) => base + Math.max(0, 55 - 15 * position)

export function roomShiritoriError(reading: string, level: Level, ceiling: Level, required: string, repeated: boolean) {
  if (!allowedLevels(ceiling).includes(level)) return 'level_locked'
  if (repeated) return 'already_used'
  const last = lastKana(reading)
  if (firstKana(reading) !== required || !last) return 'wrong_initial'
  return last === 'ん' ? 'ends_n' : null
}
