import { Center, Loader } from '@mantine/core'
import { AuthPage } from './features/auth/AuthPage'
import { Shell } from './features/Shell'
import { useSession } from '@drgn/core/session'

export default function App() {
  const phase = useSession((s) => s.phase)
  if (phase === 'loading') {
    return (
      <Center h="100%">
        <Loader />
      </Center>
    )
  }
  return phase === 'signed-out' ? <AuthPage /> : <Shell />
}
