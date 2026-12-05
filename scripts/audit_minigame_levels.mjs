// npm run test:minigames (frontend) compiles the actual shared engine before this audit.
import {createRequire} from 'node:module'
import {writeFileSync} from 'node:fs'
const require=createRequire(import.meta.url),g=require('../tmp/minigames-tests/index.js')
const rows=g.GAMES.map(game=>({game,levels:Object.fromEntries(g.LEVELS.map(level=>[level,g.availability(game,level,'normal','reading','hiragana')]))}))
const report={difficulty:'normal',answerMode:'reading',alphabet:'hiragana',minimum:12,rows}
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2))
for(const row of rows)console.log(row.game,g.LEVELS.map(level=>`${level}=${row.levels[level].count}${row.levels[level].enabled?'':' (unavailable)'}`).join(' '))
