// Interface language. English and Vietnamese ship today; the first visit
// follows the browser, and a choice made in the app is remembered.
//
// Components read strings with useT(): a hook, so the React Compiler sees the
// language as a dependency and re-renders on change. Code outside components
// (stores, notifications) calls t() at the moment it needs the text.

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { setLanguage } from '@drgn/core/api/endpoint'
import { en, type Messages } from './en'
import { vi } from './vi'

export type Locale = 'en' | 'vi'

export const locales: { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'vi', label: 'Tiếng Việt' },
]

const messages: Record<Locale, Messages> = { en, vi }

function detect(): Locale {
  const preferred = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language])
  for (const tag of preferred) {
    const lang = tag.toLowerCase().split('-')[0]
    if (lang === 'vi') return 'vi'
    if (lang === 'en') return 'en'
  }
  return 'en'
}

type LocaleStore = { locale: Locale }

export const useLocale = create<LocaleStore>()(
  persist(() => ({ locale: detect() }), { name: 'drgn-voice-locale', version: 1 }),
)

export const setLocale = (locale: Locale) => useLocale.setState({ locale })

/** Strings of the current language, for components. */
export function useT(): Messages {
  return messages[useLocale((s) => s.locale)]
}

/** Strings of the current language, read now. Not for render code. */
export function t(): Messages {
  return messages[useLocale.getState().locale]
}

function applyDocumentLanguage(locale: Locale) {
  document.documentElement.lang = locale
  // Verification emails follow the interface, not the browser.
  setLanguage(locale)
}

applyDocumentLanguage(useLocale.getState().locale)
useLocale.subscribe((s) => applyDocumentLanguage(s.locale))
