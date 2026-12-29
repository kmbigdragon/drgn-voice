import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clockText, countUp } from './clock.ts'

test('a clock shows hours only when there are any, and never days', () => {
  assert.deepEqual([0, 7, 754, 3599, 3600, 3723, 100 * 3600].map(clockText), ['0:00', '0:07', '12:34', '59:59', '1:00:00', '1:02:03', '100:00:00'])
})

test('counting up shows every second once and stops when told', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_400 })
  const shown: string[] = []
  const stop = countUp(8_000, (text) => shown.push(text))
  t.mock.timers.tick(600)
  t.mock.timers.tick(999)
  assert.deepEqual(shown, ['0:02', '0:03'])
  t.mock.timers.tick(1)
  stop()
  t.mock.timers.tick(5_000)
  assert.deepEqual(shown, ['0:02', '0:03', '0:04'])
  // A room cannot have opened in the future, whatever the clocks say.
  countUp(99_000, (text) => shown.push(text))()
  assert.equal(shown.at(-1), '0:00')
})
