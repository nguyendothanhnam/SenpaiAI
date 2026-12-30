// Run after frontend's test:minigames has compiled shared-games into tmp.
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
const require=createRequire(import.meta.url),g=require('../tmp/minigames-tests/index.js')
const previous=JSON.parse(execFileSync('git',['-c','safe.directory=E:/AI/DACN','show','HEAD:shared-games/catalog.json'],{encoding:'utf8'}))
const baseline={kanji:previous.kanji,words:previous.words,strokes:g.strokeGlyphs}
const result=g.GAMES.map(game=>({game,levels:Object.fromEntries(g.LEVELS.map(level=>[level,{before:g.availability(game,level,'normal','reading','hiragana',baseline),after:g.availability(game,level)}]))}))
writeFileSync(new URL('../tmp/minigame-level-audit.json',import.meta.url),JSON.stringify(result,null,2)+'\n')
for(const row of result)console.log(row.game,g.LEVELS.map(level=>`${level}: ${row.levels[level].before.count}->${row.levels[level].after.count} (${row.levels[level].after.enabled?'ready':'no data'})`).join(' | '))
