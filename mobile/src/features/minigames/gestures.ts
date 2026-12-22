import type { Cell } from '@games/wordsearch'
export { snappedPath } from '@games/wordsearch'
import type { Point } from '@games/geometry'
export function cellAt(point: Point, width: number, size: number): Cell | null {
  if (width <= 0 || point.x < 0 || point.y < 0 || point.x >= width || point.y >= width) return null
  return { row: Math.floor(point.y * size / width), col: Math.floor(point.x * size / width) }
}
