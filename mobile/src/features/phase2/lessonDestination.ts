export function lessonDestination(link?: string|null): `/grammar-lesson/${string}` | `/kanji/${string}` | undefined {
 if (!link)return undefined
 const lesson=/^\/grammar\/lessons\/(\d+)$/.exec(link)
 if(lesson)return `/grammar-lesson/${lesson[1]}`
 if(link.startsWith('/kanji?')) {
  const params=new URLSearchParams(link.split('?')[1])
  const character=params.get('character')||params.get('search')
  if(character && [...character].length===1)return `/kanji/${encodeURIComponent(character)}`
 }
 return undefined
}
