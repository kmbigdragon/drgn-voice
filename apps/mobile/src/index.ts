import { registerRootComponent } from 'expo'
import { registerGlobals } from 'react-native-webrtc'
import { setLanguage, setServer } from '@drgn/core/api/endpoint'
import { bootstrapSession } from '@drgn/core/session'
import { App } from './App'
import { locale } from './strings'

// packages/core expects WebRTC where browsers have it.
registerGlobals()

const server = process.env.EXPO_PUBLIC_DRGN_SERVER
if (!server) throw new Error('EXPO_PUBLIC_DRGN_SERVER is missing. Set it in apps/mobile/.env (see .env.example).')
setServer(server)
setLanguage(locale)
void bootstrapSession()

registerRootComponent(App)
