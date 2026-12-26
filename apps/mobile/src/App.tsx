import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { useSession } from '@drgn/core/session'
import { RoomScreen } from './screens/Room'
import { RoomsScreen } from './screens/Rooms'
import { SignInScreen } from './screens/SignIn'
import { useColors } from './colors'
import { useVoice } from './voice'

function Screen() {
  const c = useColors()
  const phase = useSession((s) => s.phase)
  const inRoom = useVoice((s) => s.roomId !== null)
  if (inRoom) return <RoomScreen />
  if (phase === 'ready') return <RoomsScreen />
  if (phase === 'signed-out') return <SignInScreen />
  return (
    <View style={{ flex: 1, justifyContent: 'center' }}>
      <ActivityIndicator size="large" color={c.accent} />
    </View>
  )
}

export function App() {
  const c = useColors()
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <Screen />
      </SafeAreaView>
    </SafeAreaProvider>
  )
}
