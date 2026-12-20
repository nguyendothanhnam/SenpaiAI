import { Stack } from 'expo-router'
import { MiniGamesScreen } from '../../src/screens/MiniGamesScreen'

export default function GamesRoute() {
  return <>
    <Stack.Screen options={{
      headerBackButtonDisplayMode: 'minimal',
      headerTitleStyle: { fontSize: 17, fontWeight: '700' },
    }} />
    <MiniGamesScreen />
  </>
}
