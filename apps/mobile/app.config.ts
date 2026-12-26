import type { ExpoConfig } from 'expo/config'
import { version } from './package.json'

const [major, minor, patch] = version.split('.').map(Number)

const config: ExpoConfig = {
  name: 'drgn voice',
  slug: 'drgn-voice',
  version,
  // drgn://join/<code> links, as in the desktop app.
  scheme: 'drgn',
  icon: './assets/icon.png',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'app.drgn.voice',
    buildNumber: version,
    supportsTablet: true,
    // Keeps a call going while the app is in the background.
    infoPlist: { UIBackgroundModes: ['audio'] },
  },
  android: {
    package: 'app.drgn.voice',
    versionCode: major * 10_000 + minor * 100 + patch,
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#0f766e' },
    permissions: ['android.permission.BLUETOOTH_CONNECT'],
    // The login lives in the app's cookies, which have no place in a backup.
    allowBackup: false,
    // Asked for by the WebRTC library, for a picture on top of other apps.
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'],
  },
  plugins: [
    [
      '@config-plugins/react-native-webrtc',
      {
        microphonePermission: 'drgn voice uses the microphone so you can talk in voice rooms.',
        cameraPermission: 'drgn voice uses the camera when you turn it on in a room.',
      },
    ],
  ],
}

export default config
