// The few strings the shell itself shows (menus, tray), in the system's
// language. The window content is the web app, which has its own setting.

import { app } from 'electron'

const strings = {
  en: {
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    selectAll: 'Select all',
    openLink: 'Open link in browser',
    open: 'Open drgn voice',
    update: (version: string) => `Restart to install version ${version}`,
    download: (version: string) => `Download version ${version}`,
    quit: 'Quit',
  },
  vi: {
    cut: 'Cắt',
    copy: 'Sao chép',
    paste: 'Dán',
    selectAll: 'Chọn tất cả',
    openLink: 'Mở liên kết trong trình duyệt',
    open: 'Mở drgn voice',
    update: (version: string) => `Khởi động lại để cài bản ${version}`,
    download: (version: string) => `Tải bản ${version}`,
    quit: 'Thoát',
  },
}

/** Call after the app is ready: the system language is unknown before. */
export function text() {
  const languages = [...app.getPreferredSystemLanguages(), app.getLocale()]
  return languages.some((l) => l.toLowerCase().startsWith('vi')) ? strings.vi : strings.en
}
