import { Tooltip } from '@mantine/core'
import { pingTone } from './ping'

const toneClass = {
  good: 'text-teal-700 dark:text-teal-400',
  fair: 'text-amber-600 dark:text-amber-400',
  poor: 'text-red-600 dark:text-red-400',
  pending: 'text-dim',
}

export function PingText({ ms, className = '' }: { ms: number | undefined; className?: string }) {
  if (!ms) return null
  return (
    <Tooltip label="Độ trễ khứ hồi tới máy chủ">
      <span className={`shrink-0 text-xs font-medium tabular-nums ${toneClass[pingTone(ms)]} ${className}`}>{ms} ms</span>
    </Tooltip>
  )
}
