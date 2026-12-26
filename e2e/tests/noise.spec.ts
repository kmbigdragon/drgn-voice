import { expect, roomName, test } from '../app.ts'

test('both noise filters run in the browser', async ({ user }) => {
  const alice = await user('Alice')
  const problems: string[] = []
  alice.page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  await alice.createRoom(roomName('Noise'))
  await alice.talk()
  await alice.openSettings('Voice')
  await alice.page.getByText('AI (RNNoise)').click()
  await expect(alice.page.getByText('RNNoise runs as WebAssembly SIMD')).toBeVisible()
  await alice.page.getByText('AI (DeepFilterNet)').click()
  // Loaded and measured; whether it is fast enough is up to the computer.
  await expect(alice.page.getByText(/about \d+% of one core here|too slow for DeepFilterNet/)).toBeVisible({ timeout: 40_000 })
  await alice.page.waitForTimeout(1000)
  expect(problems).toEqual([])
})
