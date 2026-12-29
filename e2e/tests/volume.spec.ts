import type { Page } from '@playwright/test'
import { expect, roomName, test } from '../app.ts'

/** The loudest sample of what the page plays within two seconds. The fake microphone beeps once a second. */
const loudness = (page: Page) =>
  page.evaluate(async () => {
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    for (const audio of document.querySelectorAll('audio')) {
      if (audio.srcObject) context.createMediaStreamSource(audio.srcObject as MediaStream).connect(new GainNode(context, { gain: audio.volume })).connect(analyser)
    }
    let loudest = 0
    const samples = new Float32Array(analyser.fftSize)
    for (const end = performance.now() + 2200; performance.now() < end; ) {
      await new Promise((resolve) => setTimeout(resolve, 15))
      analyser.getFloatTimeDomainData(samples)
      loudest = samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), loudest)
    }
    await context.close()
    return loudest
  })

test('a quiet voice can be turned up to 200%', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  // Speaks at a fifth of the fake microphone's volume.
  await alice.page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const context = new AudioContext()
      const quiet = context.createMediaStreamDestination()
      context.createMediaStreamSource(await open(constraints)).connect(new GainNode(context, { gain: 0.2 })).connect(quiet)
      return quiet.stream
    }
  })
  await alice.page.reload()
  const room = roomName('Quiet')
  await alice.createRoom(room)
  await bob.pickRoom(room)
  await bob.connected()
  await alice.talk()
  await bob.playsVoice()

  const plain = await loudness(bob.page)
  await bob.page.getByRole('navigation').getByRole('button', { name: alice.name }).click()
  const slider = bob.page.getByRole('slider', { name: 'Volume' })
  await expect(slider).toHaveAttribute('aria-valuemax', '200')
  await slider.press('End')
  await expect(bob.page.getByText('200%')).toBeVisible()
  await bob.page.waitForTimeout(500)
  const loud = await loudness(bob.page)
  expect(loud / plain).toBeGreaterThan(1.6)
  expect(loud / plain).toBeLessThan(2.4)

  // Kept for the next time, and back down it is the plain sound again.
  await slider.press('Home')
  await expect(bob.page.getByText('0%', { exact: true })).toBeVisible()
  expect(await loudness(bob.page)).toBe(0)
})
