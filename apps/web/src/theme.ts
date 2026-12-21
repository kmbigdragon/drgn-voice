import {
  ActionIcon,
  Button,
  createTheme,
  Menu,
  Modal,
  Notification,
  Popover,
  SegmentedControl,
  Tooltip,
  type MantineColorsTuple,
} from '@mantine/core'

const font = "'Google Sans Variable', 'Google Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"

// Slightly cool neutrals instead of Mantine's flat greys.
const dark: MantineColorsTuple = [
  '#c9cdd3',
  '#aeb3bb',
  '#8a909a',
  '#646a75',
  '#41454d',
  '#33363d',
  '#2a2d34',
  '#1b1d21',
  '#16171a',
  '#101113',
]

// Aqua teal of the itHUS dragon, deep enough that filled buttons stay calm.
// Same values as Tailwind's teal, so utilities and components match.
const teal: MantineColorsTuple = [
  '#f0fdfa',
  '#ccfbf1',
  '#99f6e4',
  '#5eead4',
  '#2dd4bf',
  '#14b8a6',
  '#0d9488',
  '#0f766e',
  '#115e59',
  '#134e4a',
]

// A softer red than Mantine's default for leave and mute states.
const red: MantineColorsTuple = [
  '#fff1f1',
  '#ffe0e0',
  '#fdc2c2',
  '#f89a9a',
  '#f06b6b',
  '#e34848',
  '#d03b3b',
  '#b52f2f',
  '#962828',
  '#7c2424',
]

export const theme = createTheme({
  primaryColor: 'teal',
  primaryShade: { light: 7, dark: 6 },
  colors: { dark, teal, red },
  fontFamily: font,
  fontFamilyMonospace: "ui-monospace, 'Cascadia Code', Consolas, monospace",
  headings: { fontFamily: font, fontWeight: '600' },
  defaultRadius: 'md',
  cursorType: 'pointer',
  components: {
    Button: Button.extend({ defaultProps: { radius: 'md' } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { radius: 'md' } }),
    Tooltip: Tooltip.extend({ defaultProps: { openDelay: 250, radius: 'md', fz: 'xs' } }),
    Popover: Popover.extend({ defaultProps: { radius: 'lg', shadow: 'lg' } }),
    Menu: Menu.extend({ defaultProps: { radius: 'lg', shadow: 'lg' } }),
    Modal: Modal.extend({
      defaultProps: { radius: 'lg', centered: true, overlayProps: { backgroundOpacity: 0.5, blur: 3 } },
    }),
    Notification: Notification.extend({ defaultProps: { radius: 'lg' } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { radius: 'md' } }),
  },
})
