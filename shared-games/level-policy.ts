import { LEVELS, type Level, type Game } from './types'
import { availability } from './availability'

/** JLPT numbers run in reverse: N5 is easier than N4. Unknown profiles start at N5. */
export function allowedLevels(current?: string): Level[] {
  const index = LEVELS.findIndex(level => level === current)
  return LEVELS.slice(0, Math.max(0, index) + 1)
}
export function initialGameLevel(game: Game, current?: string, requested?: string): Level {
  const allowed = allowedLevels(current)
  if (requested && allowed.includes(requested as Level)) return requested as Level
  return [...allowed].reverse().find(level => availability(game, level).enabled) || allowed[allowed.length - 1]
}
