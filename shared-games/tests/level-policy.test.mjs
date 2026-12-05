import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),g=require('../../tmp/minigames-tests/index.js')

test('current level and every easier level are selectable, unknown profiles default safely',()=>{
 assert.deepEqual(g.allowedLevels('N5'),['N5'])
 assert.deepEqual(g.allowedLevels('N3'),['N5','N4','N3'])
 assert.deepEqual(g.allowedLevels('N1'),g.LEVELS)
 assert.deepEqual(g.allowedLevels('bad'),['N5'])
})
test('missing lower-level words never select N3 or accept a harder URL override',()=>{
 for(const game of g.GAMES){
  assert.equal(g.initialGameLevel(game,'N5','N3'),'N5')
  assert.equal(g.initialGameLevel(game,'N4','N5'),'N5')
  assert.ok(g.allowedLevels('N4').includes(g.initialGameLevel(game,'N4')))
 }
 assert.equal(g.availability('shiritori','N5').enabled,false)
 assert.equal(g.initialGameLevel('shiritori','N5'),'N5')
 assert.equal(g.initialGameLevel('shiritori','N3'),'N3')
})
test('daily challenges cannot bypass learner level when vocabulary only exists at N3',()=>{
 for(const current of g.LEVELS)for(let day=1;day<=28;day++){
  const mission=g.dailyChallenge(`2026-12-${String(day).padStart(2,'0')}`,current)
  assert.ok(mission);assert.ok(g.allowedLevels(current).includes(mission.level))
  assert.ok(g.availability(mission.game,mission.level,mission.difficulty).enabled)
 }
})
