import { Center, Loader } from '@mantine/core'
import { useEffect } from 'react'
import { AuthPage } from './features/auth/AuthPage'
import { HomePage } from './features/home/HomePage'
import { Shell } from './features/Shell'
import { bootstrapSession, useSession } from '@drgn/core/session'
import { route } from './stores/route'

export default function App() {
  return route.page === 'home' ? <HomePage /> : <VoiceApp />
}

function VoiceApp() {
  const phase = useSession((s) => s.phase)
  // The home page needs no login, so the session starts only in the app.
  useEffect(() => void bootstrapSession(), [])
  if (phase === 'loading') {
    return (
      <Center h="100%">
        <Loader />
      </Center>
    )
  }
  return phase === 'signed-out' ? <AuthPage /> : <Shell />
}
