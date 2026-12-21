export type PingTone = 'good' | 'fair' | 'poor' | 'pending'

export function pingTone(ms: number | undefined): PingTone {
  if (!ms) return 'pending'
  if (ms < 80) return 'good'
  if (ms < 160) return 'fair'
  return 'poor'
}
