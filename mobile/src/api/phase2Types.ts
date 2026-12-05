import type { DailyPayload, Example } from './types'

export const levels = ['N5', 'N4', 'N3', 'N2', 'N1'] as const
export const questionTypes = ['fill_blank', 'reorder', 'true_false', 'conjugation'] as const
export type Level = typeof levels[number]
export type QuestionType = typeof questionTypes[number]
export interface Pattern { id: number; rule_name: string; japanese_pattern: string; meaning: string; question_counts: Record<QuestionType, number> }
export interface GrammarQuestion extends DailyPayload { id: number; question_type: QuestionType; jlpt_level: Level; prompt: string; grammar_rule: { id: number; rule_name: string } | null }
export interface GrammarSession { session_id: number; questions: GrammarQuestion[]; message?: string | null; selection_report?: SelectionReport; generation?: GenerationReport; fallback_to_bank?: boolean; answers?: Record<string,GrammarAnswer>; completed?: boolean }
export interface SelectionReport { requested: number; available: number; shortfall: number; reasons: string[] }
export interface GenerationReport { rejections?: {index:number; code:string; prompt?:string}[] }
export interface GeneratedSet { id:number; title:string; jlpt_level:Level; question_types:QuestionType[]; count:number; resume_session_id?:number; report?:GenerationReport }
export interface GrammarAnswer { is_correct: boolean; correct_answer: unknown; explanation_vi: string; examples: Example[]; explanation_details?: import('./types').ExplanationDetails }
export interface RuleScore { grammar_rule_id: number | null; rule_name?: string | null; questions: number; correct: number }
export interface GrammarResult { score: number; total: number; duration_seconds: number; by_rule: RuleScore[]; wrong_question_ids: number[] }
export interface Stat { total: number; correct: number; accuracy: number; rule_name?: string; grammar_rule_id?: number }
export interface GrammarStats { by_jlpt: Record<string, Stat>; weak_patterns: Stat[]; activity_7_days: { date: string; total: number; correct: number }[] }
export interface SessionOptions { jlpt_level: Level; grammar_rule_id?: number; question_types: QuestionType[]; count: number; mode: 'bank' | 'ai' | 'mixed'; question_ids?: number[]; generated_set_id?: number }
export interface Analysis { ai_status?: string; analysis_source?: string; difficulty_details?: { formula:string; token_count:number;length_bonus:number;unknown_tokens:number;factors:{factor:string;rank:number;evidence:{term:string;level:string}[]}[] };translation_check?:{status:string;confidence:string;issues:string[]}; jlpt_level: string; difficulty_score: number; analysis_note?: string; sentence_meaning?: string; translation?: string; vocabulary: { term: string; meaning: string; jlpt_level?: string; reading?:string;reading_source?:string;part_of_speech?:string;source?:string;dictionary_found?:boolean }[]; grammar_patterns?: { pattern: string; explanation: string; example?: string; source?:string }[]; grammar_points: { pattern: string; explanation: string; example?: string; source?:string }[]; suggestions: string[] }
export interface Source { type?: string; title?: string; url?: string; document_id?: number; id?: number }
export interface ChatEntry { id: number; question: string; answer: string; created_at: string; jlpt_level?: string; translation?: string; grammar_points?: { pattern?: string; explanation?: string; example?: string }[]; sources?: Source[] }
export interface Conversation { id: string; title: string; folder_id: string | null; is_pinned: boolean; mode: 'text' | 'voice'; last_activity_at: string; snippet?: string }
export interface Folder { id: string; name: string; conversation_count: number }
export interface Page<T> { items: T[]; total: number; limit: number; offset: number; has_more?: boolean }
