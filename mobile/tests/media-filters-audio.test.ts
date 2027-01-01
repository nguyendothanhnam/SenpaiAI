import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {act,create,type ReactTestRenderer} from 'react-test-renderer'
import ts from 'typescript'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {createInstance} from 'i18next'
import {resources} from '../src/i18n/resources'
import * as libraryLogic from '../src/features/library/logic'

const require=createRequire(import.meta.url)
function load<T>(path:string,mocks:Record<string,unknown>):T{
 const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{}};new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports);return module.exports as T
}
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})

async function nativeQuestionCard() {
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 const {QuestionCard}=load<typeof import('../src/components/questions/QuestionCard')>('../src/components/questions/QuestionCard.tsx',{
  '../KeyboardLayout':{KeyboardInput:'Input'},'react-native':{View:'View',StyleSheet:{create:(styles:unknown)=>styles}},
  'react-i18next':{useTranslation:(ns:string)=>({t:(key:string,options={})=>i18n.t(key,{ns,...options}),i18n})},
  '../../features/daily/logic':{elapsedAnswerTime:()=>100,toggleToken:()=>[]},'../../theme/ThemeProvider':{useTheme:()=>({colors:{primary:'orange'}})},
  '../ui':{...Object.fromEntries(['AppText','Badge','Button','Card','Muted','Title'].map(key=>[key,key])),styles:{row:{}}},
  '../placement/PlacementAudio':{PlacementAudio:'Audio'},'./AnswerExplanation':{AnswerExplanation:'Explanation'},'../KanjiLookup':{KanjiText:({text}:{text:string})=>text},
 })
 return {QuestionCard,i18n}
}

test('native listening choices wait for usable audio and lock again after media failure',async()=>{
 const {QuestionCard}=await nativeQuestionCard()
 let renderer:ReactTestRenderer|undefined,answered=0
 try{
  await act(async()=>{renderer=create(React.createElement(QuestionCard,{dailyLayout:true,item:{id:477,position:1,item_type:'listening',question_type:'listening_sentence',answered:false,payload:{audio_lesson_id:15,options:['A','B']}},index:0,total:10,busy:false,audioPath:'/daily/items/477/audio',onAnswer:()=>answered++,onNext:()=>undefined}))})
  const buttons=()=>renderer!.root.findAll(n=>String(n.type)==='Button')
  const audio=()=>renderer!.root.find(n=>String(n.type)==='Audio')
  assert.ok(buttons().every(n=>n.props.disabled));assert.equal(audio().props.audioPath,'/daily/items/477/audio')
  await act(async()=>audio().props.onReady(true));assert.ok(buttons().every(n=>!n.props.disabled))
  await act(async()=>buttons()[0].props.onPress());assert.equal(answered,1)
  await act(async()=>audio().props.onReady(false));assert.ok(buttons().every(n=>n.props.disabled))
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})

test('daily choices show one headword and furigana without revealing a reading answer', async () => {
 const {QuestionCard,i18n}=await nativeQuestionCard()
 const options=['A','B','C','D']
 const submissions:unknown[]=[]
 const vocabulary={id:1,position:1,item_type:'vocab' as const,question_type:'vocab_meaning',answered:false,
  payload:{word:'学校',reading:'がっこう',prompt:'学校（がっこう）',options}}
 const kanji={...vocabulary,id:2,item_type:'kanji' as const,question_type:'kanji_reading',
  payload:{kanji:'学',reading:'がく',prompt:'Chọn cách đọc đúng của 学',options:['がく','こう','はな','うみ']}}
 const element=(item:typeof vocabulary | typeof kanji)=>React.createElement(QuestionCard,{
  key:item.id,dailyLayout:true,item,index:0,total:10,busy:false,onAnswer:answer=>submissions.push(answer),onNext:()=>undefined,
 })
 let renderer:ReactTestRenderer|undefined
 try {
  await act(async()=>{renderer=create(element(vocabulary))})
  const selectable=()=>renderer!.root.findAll(node=>String(node.type)==='AppText'&&node.props.selectable).map(node=>node.props.children)
  const buttons=()=>renderer!.root.findAll(node=>String(node.type)==='Button')
  assert.deepEqual(selectable(),['がっこう','学校'])
  assert.equal(renderer!.root.findAll(node=>String(node.type)==='Title').length,0)
  assert.deepEqual(buttons().map(node=>node.props.title),options)
  assert.ok(buttons().every(node=>node.props.variant==='secondary'))
  await act(async()=>buttons()[1].props.onPress())
  assert.deepEqual(submissions,['B'])
  await act(async()=>renderer!.update(element(kanji)))
  assert.deepEqual(selectable(),['学'])
  assert.ok(renderer!.root.findAll(node=>String(node.type)==='AppText').some(node=>node.props.children===i18n.t('phase1.daily.chooseReading',{ns:'mobile'})))
 } finally { if(renderer)await act(async()=>renderer!.unmount()) }
})

test('native library keeps exactly four filter controls and preserves level/type in My documents',async()=>{
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 let lastFilters:Record<string,unknown>={}
 const routes:string[]=[]
 const document={id:1,title:'Owned notes',scope:'personal',is_mine:true,can_edit:true,can_delete:true}
 const {LibraryScreen}=load<typeof import('../src/screens/LibraryScreen')>('../src/screens/LibraryScreen.tsx',{
  '../components/KeyboardLayout':{KeyboardLayout:'Layout',KeyboardFlatList:({ListHeaderComponent,renderItem,data}:{ListHeaderComponent:React.ReactNode;renderItem:(value:{item:unknown})=>React.ReactNode;data:unknown[]})=>React.createElement('List',null,ListHeaderComponent,...data.map(item=>renderItem({item})))},
  'react-native':{View:'View',RefreshControl:'RefreshControl',Alert:{alert:()=>undefined}},'expo-router':{router:{push:(route:string)=>routes.push(route)}},
  'react-query':{useInfiniteQuery:(key:unknown[])=>{lastFilters=key[3] as Record<string,unknown>;return{data:{pages:[{items:[document]}]},refetch:()=>undefined}},useQuery:(key:unknown[])=>({data:key[2]==='categories'?{document_types:['grammar'],jlpt_levels:['N3']}:{total_documents:1,vector_chunks:0},refetch:()=>undefined})},
  'react-i18next':{useTranslation:(ns:string)=>({t:(key:string,options={})=>i18n.t(key,{ns,...options}),i18n})},
  '../api/services':{libraryAPI:{}},'../auth/AuthProvider':{useAuth:()=>({user:{id:1}})},'../i18n/LanguageProvider':{useLanguage:()=>({language:'vi'})},'../theme/ThemeProvider':{useTheme:()=>({colors:{}})},
  '../features/library/logic':{DOCUMENT_TYPES:['grammar'],JLPT_LEVELS:['N5','N4','N3','N2','N1'],nextPageOffset:()=>undefined,uniqueDocuments:()=>[document]},'../utils/getErrorMessage':{getErrorMessage:()=>''},
  '../components/ui':{...Object.fromEntries(['AppText','Button','EmptyBanner','ErrorNotice','IconButton','Muted','Title'].map(key=>[key,key])),styles:{row:{}}},
  '../components/InfoBottomSheet':{InfoBottomSheet:'Info'},'../components/SelectionBar':{HorizontalFilterChips:'Filters'},
  '../components/ChoiceSheet':{ChoiceSheet:'Sheet'},'../components/library/DocumentCard':{DocumentCard:'DocumentCard'},'../components/SkeletonList':{SkeletonList:'Skeleton'},
 })
 let renderer:ReactTestRenderer|undefined
 try{
  await act(async()=>{renderer=create(React.createElement(LibraryScreen))})
  const filters=()=>renderer!.root.find(n=>String(n.type)==='Filters')
  const tap=async(title:string)=>act(async()=>{
   const option=filters().props.options.find((option:{label:string})=>option.label===title)
   assert.ok(option)
   filters().props.onSelect(option.value)
  })
  const choose=async(value:string)=>act(async()=>renderer!.root.find(n=>String(n.type)==='Sheet').props.onSelect(value))
  await tap(i18n.t('library.allLevels'));await choose('N3')
  await tap(i18n.t('library.allTypes'));await choose('grammar')
  await tap(i18n.t('library.scope.all'));await choose('mine')
  assert.equal(lastFilters.jlpt_level,'N3');assert.equal(lastFilters.document_type,'grammar');assert.equal(lastFilters.scope,'mine');assert.equal(lastFilters.query,'')
  assert.equal(renderer!.root.findAll(n=>String(n.type)==='Input').length,0)
  assert.equal(renderer!.root.findAll(n=>String(n.type)==='DocumentCard').length,1)
  const filterTitles=['N3',i18n.t('library.sortOptions.newest'),i18n.t('library.documentTypes.grammar'),i18n.t('library.scope.mine')]
  assert.deepEqual(filters().props.options.map((option:{label:string})=>option.label),filterTitles)
  const add=renderer!.root.find(n=>String(n.type)==='IconButton'&&n.props.icon==='add-outline')
  assert.equal(add.props.label,i18n.t('library.addNewDocument'))
  await act(async()=>add.props.onPress())
  assert.deepEqual(routes,['/library-editor'])
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})

test('library editor keeps one draft across tabs and previews imported text before saving', async () => {
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 const fetched:unknown[][]=[], saved:unknown[]=[], routes:unknown[]=[]
 let confirmImport:(()=>void)|undefined
 const {LibraryEditorScreen}=load<typeof import('../src/screens/LibraryEditorScreen')>('../src/screens/LibraryEditorScreen.tsx',{
  '../components/KeyboardLayout':{KeyboardInput:'Input'},
  'react-native':{View:'View',Alert:{alert:(_title:string,_message?:string,buttons?:{onPress?:()=>void}[])=>{confirmImport=buttons?.at(-1)?.onPress}}},
  'expo-router':{router:{replace:(route:unknown)=>routes.push(route)},useLocalSearchParams:()=>({}),usePreventRemove:()=>()=>undefined},
  'react-query':{
   useQuery:()=>({}),
   useMutation:(run:(value:string)=>Promise<unknown>,handlers:{onSuccess:(value:unknown)=>void;onSettled?:()=>void})=>({
    mutate:async (value:string)=>{handlers.onSuccess(await run(value));handlers.onSettled?.()},
   }),
  },
  'react-i18next':{useTranslation:(ns:string)=>({t:(key:string,options={})=>i18n.t(key,{ns,...options}),i18n})},
  '../api/services':{libraryAPI:{
   fetchUrl:async (...args:unknown[])=>{fetched.push(args);return{title:'Imported title',content:'Imported text'}},
   create:async (payload:unknown)=>{saved.push(payload);return{id:12}},
  },queryClient:{invalidateQueries:()=>undefined}},
  '../auth/AuthProvider':{useAuth:()=>({user:{id:1}})},'../theme/ThemeProvider':{useTheme:()=>({colors:{}})},
  '../features/library/logic':libraryLogic,'../utils/getErrorMessage':{getErrorMessage:()=>''},
  '../components/ui':{...Object.fromEntries(['AppText','Button','Card','ErrorNotice','Loading','Muted','Screen','Title'].map(key=>[key,key])),styles:{row:{},field:{}}},
  '../components/InfoBottomSheet':{InfoBottomSheet:'Info'},'../components/SelectionBar':{SegmentedTabs:'Tabs'},
  '../components/ChoiceSheet':{ChoiceSheet:'Sheet'},
 })
 let renderer:ReactTestRenderer|undefined
 try{
  await act(async()=>{renderer=create(React.createElement(LibraryEditorScreen))})
  const tabs=()=>renderer!.root.find(n=>String(n.type)==='Tabs')
  const input=(key:string)=>renderer!.root.find(n=>String(n.type)==='Input'&&n.props.accessibilityLabel===i18n.t(key))
  const button=(key:string)=>renderer!.root.find(n=>String(n.type)==='Button'&&n.props.title===i18n.t(key))
  assert.equal(tabs().props.value,'manual')
  assert.throws(()=>input('library.fields.sourceUrl'))
  await act(async()=>input('library.fields.title').props.onChangeText('My draft'))
  await act(async()=>input('library.fields.content').props.onChangeText('Original text'))
  await act(async()=>tabs().props.onSelect('url'))
  assert.throws(()=>input('library.fields.content'))
  await act(async()=>input('library.fields.sourceUrl').props.onChangeText('https://example.com/lesson'))
  await act(async()=>button('library.workspace.extractFull').props.onPress())
  await act(async()=>button('library.fetchFromUrl').props.onPress())
  assert.deepEqual(fetched,[])
  assert.ok(confirmImport)
  await act(async()=>confirmImport!())
  assert.deepEqual(fetched,[['https://example.com/lesson','grammar','full']])
  assert.deepEqual(saved,[])
  assert.equal(tabs().props.value,'manual')
  assert.equal(input('library.fields.title').props.value,'My draft')
  assert.equal(input('library.fields.content').props.value,'Imported text')
  await act(async()=>button('library.addDocument').props.onPress())
  assert.deepEqual(saved,[{title:'My draft',content:'Imported text',document_type:'grammar',jlpt_level:null,tags:[],source_url:'https://example.com/lesson'}])
  assert.deepEqual(routes,[{pathname:'/library-document/[id]',params:{id:'12'}}])
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})

test('folder row actions retain rename and both deletion confirmation paths', async () => {
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'mobile'})
 const folder={id:'folder-1',name:'JLPT',conversation_count:3}
 const actions:unknown[][]=[]
 let alertButtons:{onPress?:()=>void}[]=[]
 const {ChatFoldersScreen}=load<typeof import('../src/screens/ChatFoldersScreen')>('../src/screens/ChatFoldersScreen.tsx',{
  'react-native':{
   View:'View',StyleSheet:{create:(styles:unknown)=>styles,hairlineWidth:1},
   FlatList:({ListHeaderComponent,renderItem}:{ListHeaderComponent:React.ReactNode;renderItem:(entry:{item:typeof folder;index:number})=>React.ReactNode})=>
    React.createElement('List',null,ListHeaderComponent,renderItem({item:folder,index:0})),
   Alert:{alert:(_title:string,_message:string,buttons:typeof alertButtons)=>{alertButtons=buttons}},
  },
  'react-query':{useQuery:()=>({data:[folder]}),useMutation:()=>({mutate:(work:()=>unknown)=>work()})},
  'react-i18next':{useTranslation:()=>({t:i18n.t.bind(i18n),i18n})},
  '../api/phase2':{chatAPI:{renameFolder:(...args:unknown[])=>actions.push(args),removeFolder:(...args:unknown[])=>actions.push(args)}},
  '../api/services':{queryClient:{}},'../auth/AuthProvider':{useAuth:()=>({user:{id:1}})},'../theme/ThemeProvider':{useTheme:()=>({colors:{}})},
  '../components/ui':{Button:'Button',ErrorNotice:'Error',IconButton:'IconButton',Title:'Title',styles:{screen:{}}},
  '../components/GroupedListCard':{ListRow:({trailing,...props}:{trailing:React.ReactNode})=>React.createElement('Row',props,trailing)},
  '../components/NameDialog':{NameDialog:'Dialog'},'../utils/getErrorMessage':{getErrorMessage:()=>''},
 })
 let renderer:ReactTestRenderer|undefined
 try {
  await act(async()=>{renderer=create(React.createElement(ChatFoldersScreen))})
  const row=renderer!.root.find(n=>String(n.type)==='Row')
  const button=(icon:string)=>row.find(n=>String(n.type)==='IconButton'&&n.props.icon===icon)
  assert.equal(row.props.title,'JLPT')
  assert.equal(row.props.detail,i18n.t('phase2.folderConversations',{count:3}))
  await act(async()=>button('pencil-outline').props.onPress())
  const dialog=renderer!.root.find(n=>String(n.type)==='Dialog')
  assert.equal(dialog.props.value,'JLPT')
  await act(async()=>dialog.props.onSave('JLPT N3'))
  await act(async()=>button('trash-outline').props.onPress())
  assert.deepEqual(actions,[['folder-1','JLPT N3']])
  await act(async()=>alertButtons[1].onPress?.())
  await act(async()=>button('trash-outline').props.onPress())
  await act(async()=>alertButtons[2].onPress?.())
  assert.deepEqual(actions,[['folder-1','JLPT N3'],['folder-1',false]])
  await act(async()=>alertButtons[1].onPress?.())
  assert.deepEqual(actions,[['folder-1','JLPT N3'],['folder-1',false],['folder-1',true]])
 } finally { if(renderer)await act(async()=>renderer!.unmount()) }
})
