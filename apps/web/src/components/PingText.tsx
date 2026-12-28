import { Tooltip } from '@mantine/core'
import type { Route } from '@drgn/core/media/link'
import { useT } from '../i18n'
import { pingTone } from './ping'

const toneClass = {
  good: 'text-teal-700 dark:text-teal-400',
  fair: 'text-amber-600 dark:text-amber-400',
  poor: 'text-red-600 dark:text-red-400',
  pending: 'text-dim',
}

type Props = {
  ms: number | undefined
  /** Which way it was measured, where that is known: it explains most high numbers. */
  route?: Route | 'tunnel' | null
  className?: string
}

export function PingText({ ms, route, className = '' }: Props) {
  const T = useT()
  if (!ms) return null
  return (
    <Tooltip label={route ? `${T.ping.tooltip}, ${T.ping.route[route]}` : T.ping.tooltip}>
      <span className={`shrink-0 text-xs font-medium tabular-nums ${toneClass[pingTone(ms)]} ${className}`}>{ms} ms</span>
    </Tooltip>
  )
}
