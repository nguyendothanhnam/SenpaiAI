import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {act,create,type ReactTestRenderer} from 'react-test-renderer'
import ts from 'typescript'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {createInstance} from 'i18next'
import {LEVELS} from '../../shared-games/types'
import {allowedLevels} from '../../shared-games/level-policy'
import {kanjiFor,wordsFor} from '../../shared-games/data'
import {strokeGlyphs} from '../../shared-games/missing-stroke'
import {GameRuntime} from '../src/features/minigames/runtime'
import {resources} from '../src/i18n/resources'
const require=createRequire(import.meta.url)
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})

test('native game picker shows all five levels, locks only harder levels and starts N5/N4 cipher boards',async()=>{
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 const user={id:42,current_jlpt_level:'N3'}
 const coins={busy:false,state:'idle',complete:async()=>undefined,begin:async()=>undefined}
 const mocks:Record<string,unknown>={
  '@expo/vector-icons':{Feather:'Icon'},'../components/AppDialog':{AppDialog:'Dialog'},'../components/minigames/GameGuide':{GameGuide:'Guide'},
  '../components/InfoBottomSheet':{InfoBottomSheet:'Info'},
  'react-native':{Pressable:'Pressable',ScrollView:'Scroll',View:'View',AccessibilityInfo:{isReduceMotionEnabled:async()=>false,addEventListener:()=>({remove(){}})},AppState:{addEventListener:()=>({remove(){}})}},
  'react-native-safe-area-context':{SafeAreaView:'Safe'},'expo-haptics':{},
  'expo-router':{Stack:{Screen:'StackScreen'},router:{back(){}},useFocusEffect:(fn:()=>void)=>React.useEffect(fn,[fn]),useLocalSearchParams:()=>({game:'cipher',level:'N5'}),useNavigation:()=>({dispatch(){}}),usePreventRemove(){}},
  'react-i18next':{useTranslation:(ns:string)=>({t:(key:string,options={})=>i18n.t(key,{ns,...options})})},
  '../auth/AuthProvider':{useAuth:()=>({user})},'../theme/ThemeProvider':{useTheme:()=>({colors:{}})},
  '../features/minigames/native':{gameStore:{read:async()=>({entries:{}})},recipeStore:{},gamePools:{prepare:async(level:typeof LEVELS[number])=>({kanji:kanjiFor(level),words:wordsFor(level),strokes:strokeGlyphs.filter(g=>g.level===level)})}},
  '../features/minigames/runtime':{GameRuntime},'../components/minigames/Wave2Board':{Wave2Board:'Wave2Board'},'../components/minigames/GameBoard':{GameBoard:'Board'},
  '../components/ChoiceSheet':{ChoiceSheet:'Sheet'},'../components/ui':{...Object.fromEntries(['AppText','Button','Card','ErrorNotice','Muted','Screen','Title'].map(n=>[n,n])),styles:{row:{}}},
  '../features/minigames/useRoundCoins':{useRoundCoins:()=>coins},'../components/minigames/CoinReward':{CoinReward:'CoinReward'},
 }
 const code=ts.transpileModule(readFileSync(new URL('../src/screens/MiniGameScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{} as typeof import('../src/screens/MiniGameScreen')};new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports)
 for(const current of LEVELS){
  user.current_jlpt_level=current
  let renderer:ReactTestRenderer|undefined
  try{
   await act(async()=>{renderer=create(React.createElement(module.exports.MiniGameScreen))})
   const sheet=()=>renderer!.root.find(n=>String(n.type)==='Sheet')
   const open=()=>renderer!.root.find(n=>String(n.type)==='Button'&&String(n.props.title).startsWith(i18n.t('minigames.level')+':')).props.onPress()
   await act(async()=>open())
   const options=sheet().props.options as {value:string;disabled:boolean}[]
   assert.deepEqual(options.map(o=>o.value),[...LEVELS])
   for(const option of options)assert.equal(option.disabled,!allowedLevels(current).includes(option.value as typeof LEVELS[number]))
   if(current==='N5'||current==='N4'){
    await act(async()=>sheet().props.onSelect(current))
    await act(async()=>renderer!.root.find(n=>String(n.type)==='Button'&&n.props.title===i18n.t('minigames.start')).props.onPress())
    assert.equal(renderer!.root.find(n=>String(n.type)==='Board').props.round.session.level,current)
   }
  }finally{if(renderer)await act(async()=>renderer!.unmount())}
 }
})
