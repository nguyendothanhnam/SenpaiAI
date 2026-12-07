export type GrammarStatus = 'not_started' | 'studied' | 'mastered'
export const grammarStatuses: GrammarStatus[] = ['not_started', 'studied', 'mastered']
export const grammarLevels = ['N5', 'N4', 'N3', 'N2', 'N1']
export interface GrammarExample { ja: string; vi?: string; en?: string; romaji?: string; tokens?: { text: string; reading: string }[] }
export interface GrammarItem { id: number; grammar_rule_id: number; title: string; pattern: string; jlpt_level: string; status: GrammarStatus; formation?: string; meaning?: string; example?: GrammarExample | null }
export interface GrammarDetail extends GrammarItem {
  usage_notes: string; examples: GrammarExample[]; common_errors: string[]; comparisons: string[]; content_language?: string; translation_method?: string
  sources?: { name: string; url: string; license: string; license_url: string; notice_url: string }[]
  quick_questions: { id: number; prompt: string; question_type: string }[]
}
export function romanization(title: string) {
  return title.match(/\(([a-zA-Z][a-zA-Z\s'.,-]*)\)\s*$/)?.[1] || ''
}
export function normalizeSearch(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim()
}
export function filterGrammar(items: GrammarItem[], level: string, status: string, search: string) {
  const query = normalizeSearch(search)
  return items.filter(item => (!level || item.jlpt_level === level) && (!status || item.status === status) &&
    (!query || normalizeSearch([item.pattern, item.title, item.meaning].join(' ')).includes(query)))
}
export function grammarPage<T>(items: T[], requestedPage: number, size: number) {
  const pages = Math.max(1, Math.ceil(items.length / size))
  const page = Math.min(Math.max(1, requestedPage), pages)
  return { page, pages, start: items.length ? (page - 1) * size + 1 : 0, end: Math.min(page * size, items.length), items: items.slice((page - 1) * size, page * size) }
}
export function pageNumbers(page: number, pages: number) {
  return [...new Set([1, page - 1, page, page + 1, pages])].filter(value => value > 0 && value <= pages).sort((a, b) => a - b)
}
