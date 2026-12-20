export function nativeLearningRoute(href:string): '/(tabs)/daily' | '/grammar' | '/kanji' | '/listening' | '/study/flashcard' | '/(tabs)/chat' | '/placement' | '/games' | '/(tabs)/library' | null {
 if(!href.startsWith('/')||href.startsWith('//'))return null
 const path=href.split('?')[0]
 const routes:Record<string,ReturnTypeRoute>={'/library':'/(tabs)/library','/daily':'/(tabs)/daily','/grammar':'/grammar','/grammar/practice':'/grammar','/kanji':'/kanji','/listening':'/listening','/flashcard':'/study/flashcard','/chat':'/(tabs)/chat','/placement':'/placement','/games':'/games'}
 return Object.prototype.hasOwnProperty.call(routes,path)?routes[path]:null
}
type ReturnTypeRoute='/(tabs)/daily' | '/grammar' | '/kanji' | '/listening' | '/study/flashcard' | '/(tabs)/chat' | '/placement' | '/games' | '/(tabs)/library'
