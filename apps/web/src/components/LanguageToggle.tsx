import { ActionIcon, Tooltip } from '@mantine/core'
import { setLocale, useLocale, useT } from '../i18n'

/** Switches between the two languages; shows the current one. */
export function LanguageToggle() {
  const locale = useLocale((s) => s.locale)
  const T = useT()
  return (
    <Tooltip label={T.language.switchTo}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="lg"
        onClick={() => setLocale(locale === 'vi' ? 'en' : 'vi')}
        aria-label={`${T.language.label}: ${T.language.switchTo}`}
      >
        <span className="text-[12px] font-semibold tracking-wide">{locale === 'vi' ? 'VI' : 'EN'}</span>
      </ActionIcon>
    </Tooltip>
  )
}
