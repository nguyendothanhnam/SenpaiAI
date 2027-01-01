import { api } from './services'
export type ListeningMode = 'dictation' | 'cloze' | 'comprehension'
export interface ListeningLesson { id:number; title:string; jlpt_level:string; topic:string; description:string; duration_ms:number; source:string; video_url?:string; subtitles_unreviewed?:boolean; segments: { ja:string; vi?:string; start_ms:number; end_ms:number }[] }
export interface ListeningQuestion { id:string; mode:ListeningMode; segment_index:number; prefix?:string; suffix?:string; options?:{id:string;text:string}[] }
export interface ListeningResult { id:number; score:number; correct_count:number; total:number; mode:ListeningMode; created_at:string; results:{question_id:string; correct:boolean; expected:string; submitted:string; transcript:string}[] }
export const listeningAPI = {
  list: (level:string, search:string, offset=0,source='',topic='') => api.get<{items:ListeningLesson[];total:number;facets:{sources:{value:string;count:number}[];topics:{value:string;count:number}[]}}>('/listening/lessons', {params:{jlpt_level:level,search:search||undefined,offset,limit:20,source:source||undefined,topic:topic||undefined}}).then(r=>r.data),
  lesson: (id:number) => api.get<ListeningLesson>(`/listening/lessons/${id}`).then(r=>r.data),
  exercises: (id:number) => api.get<{revision:string;questions:ListeningQuestion[]}>(`/listening/lessons/${id}/exercises`).then(r=>r.data),
  history: (id:number) => api.get<{items:ListeningResult[]}>(`/listening/lessons/${id}/attempts`).then(r=>r.data.items),
  submit: (id:number, mode:ListeningMode, revision:string, answers:Record<string,string>, duration_ms:number) => api.post<ListeningResult>(`/listening/lessons/${id}/attempts`, {mode,revision,answers:Object.entries(answers).map(([question_id,answer])=>({question_id,answer})),duration_ms}).then(r=>r.data),
}
