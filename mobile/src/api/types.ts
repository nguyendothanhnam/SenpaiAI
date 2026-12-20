import type { UserAvatar } from '../../../frontend/src/services/avatarTypes'

export type Language = 'vi' | 'en'

export interface User extends UserAvatar {
  id: number
  email: string
  username: string
  is_active: boolean
  current_jlpt_level: string
  learning_goals: string[]
  exercise_points: number
  created_at: string
  ui_language?: Language | null
}

export interface Rewards {
  active_theme_id?: string
  active_background_id?: string | null
  unlocked?: { themes: string[]; backgrounds: string[] }
  points_balance: number
  current_streak: number
  longest_streak: number
  last_completed_date: string | null
}

export interface DailyOverview {
  selection_report?: import('./phase2Types').SelectionReport
  task_id: number
  date: string
  status: 'in_progress' | 'completed'
  progress: { total_items: number; answered_items: number; correct_count: number; all_answered: boolean }
  items: DailyItem[]
  reward?: { points_awarded: number; streak: number; breakdown: RewardBreakdown }
  server_now_ms?: number
  received_at_ms?: number
}

export interface Example { ja: string; vi?: string; en?: string }
export interface DailyPayload { audio_lesson_id?:number; prompt_key?:string;
  selection?: { requested_level: string; actual_level: string; fallback: boolean; review_mode: boolean; cooldown_relaxed: boolean }
  prompt?: string; statement?: string; options?: string[]; tokens?: string[]
  base_form?: string; target_form?: string; kanji?: string; word?: string; reading?: string
  level?: string; jlpt_level?: string; meaning?: string
}
export interface DailyItem {
  id: number; position: number; item_type: 'grammar' | 'kanji' | 'vocab' | 'flashcard' | 'listening'
  question_type: string; payload: DailyPayload; answered: boolean
  user_answer?: unknown; is_correct?: boolean | null; correct_answer?: unknown; explanation?: string; examples?: Example[]; explanation_details?: ExplanationDetails
}
export interface RewardBreakdown {
  base_points: number; correct_points: number; perfect_bonus: number
  streak_bonus: number; streak_milestone_bonus: number; total_points: number
}
export interface ExplanationDetails { reason?: string | null; wrong_choice?: Array<{character?: string; word?: string; reading?: string; meaning?: string; onyomi?: string[]; kunyomi?: string[]}> | null; kanji?: {character?: string; meaning?: string; onyomi?: string[]; kunyomi?: string[]} | null; vocabulary?: {word?: string; reading?: string; meaning?: string} | null; grammar_rule?: {name?: string; pattern?: string; usage?: string} | null; examples?: Array<{ja?: string; vi?: string; word?: string; reading?: string; meaning?: string}>; link?: string | null }
export interface DailyAnswerResult { is_correct: boolean; correct_answer: unknown; explanation: string; examples?: Example[]; all_answered: boolean; explanation_details?: ExplanationDetails }
export interface DailyCompletion { points_awarded: number; breakdown: RewardBreakdown; streak: number; balance: number }
export interface DailyHistory { date: string; points_awarded: number; streak: number; correct_count: number; total_items: number }

export type DocumentType = 'vocabulary' | 'kanji' | 'conversation' | 'grammar' | 'lesson' | 'culture' | 'example'
export type DocumentScope = 'all' | 'mine' | 'system'
export interface LibraryDocument {
  id: number; title: string; content: string; document_type: string; jlpt_level?: string | null
  tags: string[]; source_url?: string | null; created_at: string; updated_at?: string | null
  content_preview?: string; indexing_warning?: string | null; relevance_score?: number
  scope?: 'system' | 'personal'; is_mine?: boolean; can_edit?: boolean; can_delete?: boolean
}
export interface LibraryPage { fallback_used?: boolean; items: LibraryDocument[]; total?: number; limit: number; offset: number }
export interface LibraryStats { total_documents: number; document_types: Record<string, number> | number; jlpt_levels: Record<string, number> | number; vector_chunks: number }
export interface LibraryCategories { document_types: string[]; jlpt_levels: string[]; tags?: string[]; personal_tags?: string[] }
export interface DocumentPayload { title: string; content: string; document_type: string; jlpt_level: string | null; tags: string[]; source_url: string | null }
export type LibrarySort = 'newest' | 'oldest' | 'alphabetical' | 'alphabetical_desc' | 'relevance'
export type LibrarySearchMode = 'title' | 'content' | 'semantic'
export interface LibraryFilters { tag?: string; sort?: LibrarySort; mode?: LibrarySearchMode; query: string; document_type: string; jlpt_level: string; scope: DocumentScope; language: Language }
