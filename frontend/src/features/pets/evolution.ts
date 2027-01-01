import type { PetSpecies } from './types'

export const stageLevels = { baby: 1, adult: 15, elder: 30 } as const
export type PetStage = keyof typeof stageLevels

export function getPetStage(level: number): PetStage {
  if (level < stageLevels.adult) return 'baby'
  if (level < stageLevels.elder) return 'adult'
  return 'elder'
}

export function nextPetStage(level: number) {
  const current = getPetStage(level)
  if (current === 'elder') return null
  const next: PetStage = current === 'baby' ? 'adult' : 'elder'
  return { next, remaining: stageLevels[next] - level }
}

export function stageNameKey(species: PetSpecies, stage: PetStage) {
  return stage === 'baby' ? `evolution.baby.${species}` as const : `evolution.${stage}` as const
}
