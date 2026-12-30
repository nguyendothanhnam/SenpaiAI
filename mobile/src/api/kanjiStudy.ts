import { api } from './services'
export interface KanjiStudyReview { character:string; level:string; method:'review'|'quiz'; reviewed_at:string }
export interface KanjiStudyProgress { items:KanjiStudyReview[]; total:number }
export const kanjiStudyAPI={
  get:()=>api.get<KanjiStudyProgress>('/kanji-study/progress').then(r=>r.data),
  review:(character:string,method:'review'|'quiz')=>api.put<KanjiStudyReview>(`/kanji-study/progress/${encodeURIComponent(character)}`,{method}).then(r=>r.data),
}
