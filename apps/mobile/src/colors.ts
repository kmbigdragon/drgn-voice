// The web app's colors, following the system's light or dark mode.

import { useColorScheme } from 'react-native'

const light = {
  background: '#f3f5f7',
  surface: '#ffffff',
  line: '#dfe3e8',
  text: '#1a1d21',
  dim: '#69717c',
  accent: '#0f766e',
  onAccent: '#ffffff',
  accentSoft: '#d5f1ec',
  danger: '#c0322b',
  tile: '#e2e7ec',
}
export type Colors = typeof light

const dark: Colors = {
  background: '#141518',
  surface: '#1e2024',
  line: '#30333a',
  text: '#e8eaed',
  dim: '#9aa1ab',
  accent: '#0f8a80',
  onAccent: '#ffffff',
  accentSoft: '#123b38',
  danger: '#d0453d',
  tile: '#282b30',
}

export const useColors = (): Colors => (useColorScheme() === 'dark' ? dark : light)
