export const learningSections=['overview','roadmap','skills','reports'] as const
export type LearningSection=typeof learningSections[number]
export function learningSection(value:unknown):LearningSection {
 return learningSections.includes(value as LearningSection)?value as LearningSection:'overview'
}
export function learningSectionKey(userId?:number) { return `learning-section:${userId || 'guest'}` }
