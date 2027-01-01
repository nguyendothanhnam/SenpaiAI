import { dailyAPI, type DailyTask } from '../../services/api'
import type { LearningAction, LearningMistake, LearningPage } from '../../services/learning'

export type DailyTaskView = DailyTask & { _server_now_ms?: number; _fetched_at_ms?: number }
export const todayKey = (account?: number) => ['daily', 'today', account] as const

export async function readDailyTask(): Promise<DailyTaskView> {
  const response = await dailyAPI.getToday()
  const now = Date.parse(response.headers.date || '')
  return { ...response.data, _server_now_ms: Number.isFinite(now) ? now : undefined, _fetched_at_ms: Date.now() }
}

export function dailyContentUnavailable(failure: unknown) {
  const error = failure as { response?: { status?: number; data?: { detail?: { code?: string } } } }
  return error?.response?.status === 409 && error.response.data?.detail?.code === 'not_enough_content'
}

export type TodayStep =
  | { id: 'daily'; href: string; completed: boolean; started: boolean; readyToSubmit: boolean; answered: number; total: number }
  | { id: 'flashcards'; href: string; count: number }
  | { id: 'mistakes'; href: string; count: number; item: LearningMistake }
  | { id: 'practice'; href: string; skill?: LearningAction['skill']; reason?: 'weakest_skill' | 'build_skill' }

export function todaySteps(task: DailyTask | undefined, due: number | undefined, mistakes: LearningPage<LearningMistake> | undefined, actions: LearningAction[] = []): TodayStep[] {
  const steps: TodayStep[] = []
  if (task) {
    const completed = task.status === 'completed'
    const readyToSubmit = !completed && task.progress.all_answered
    const started = !completed && task.progress.answered_items > 0 && !readyToSubmit
    steps.push({ id: 'daily', href: started ? '/daily?resume=1' : '/daily', completed, started, readyToSubmit,
      answered: task.progress.answered_items, total: task.progress.total_items })
  }
  if (due && due > 0) steps.push({ id: 'flashcards', href: '/flashcard/play?today=1', count: due })
  const mistake = mistakes?.items[0]
  if (mistake && mistakes) steps.push({ id: 'mistakes', href: '/mistakes?pending=1', count: mistakes.total, item: mistake })
  else {
    const practice = actions.find(action => action.reason === 'weakest_skill' || action.reason === 'build_skill')
    steps.push({ id: 'practice', href: practice?.href || '/kanji?mode=study', skill: practice?.skill,
      reason: practice?.reason === 'weakest_skill' ? 'weakest_skill' : 'build_skill' })
  }
  return steps
}
