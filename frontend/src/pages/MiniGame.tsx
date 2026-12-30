import { Navigate, useParams } from 'react-router-dom'
import { GAMES, LEVELS, type Game, type Level } from '../../../shared-games'
import { lazy, useCallback } from 'react'
import { useQueryClient } from 'react-query'
import { useAuth } from '../services/auth'
import GameFrame from '../components/minigames/GameFrame'
import { isPractice } from '../features/gameHub/practice'
const PracticeArcade = lazy(() => import('../components/minigames/PracticeArcade'))
const FreeShiritori = lazy(() => import('../components/minigames/FreeShiritori'))
export default function MiniGame() {
  const { gameId } = useParams(), { user } = useAuth()
  const cache=useQueryClient()
  const synced=useCallback(()=>{void cache.invalidateQueries(['learning',user?.id]);void cache.invalidateQueries(['gameReview',user?.id])},[cache,user?.id])
  if (user && gameId === 'shiritori-free') return <FreeShiritori key={user.id} account={user.id} />
  if (user && isPractice(gameId)) return <PracticeArcade key={user.id + ':' + gameId}
    account={user.id} game={gameId} preferred={user.current_jlpt_level} />
  if (!user || !GAMES.includes(gameId as Game)) return <Navigate to="/games" replace />
  return <GameFrame key={`${user.id}:${gameId}`} game={gameId as Game} account={user.id} preferredLevel={LEVELS.includes(user.current_jlpt_level as Level)?user.current_jlpt_level as Level:undefined} onLearningSynced={synced} />
}
