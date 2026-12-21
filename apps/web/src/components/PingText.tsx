import { Tooltip } from '@mantine/core'
import { useT } from '../i18n'
import { pingTone } from './ping'

const toneClass = {
  good: 'text-teal-700 dark:text-teal-400',
  fair: 'text-amber-600 dark:text-amber-400',
  poor: 'text-red-600 dark:text-red-400',
  pending: 'text-dim',
}

export function PingText({ ms, className = '' }: { ms: number | undefined; className?: string }) {
  const T = useT()
  if (!ms) return null
  return (
    <Tooltip label={T.ping.tooltip}>
      <span className={`shrink-0 text-xs font-medium tabular-nums ${toneClass[pingTone(ms)]} ${className}`}>{ms} ms</span>
    </Tooltip>
  )
}
