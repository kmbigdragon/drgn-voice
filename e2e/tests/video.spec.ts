import { expect, roomName, tapWire, test } from '../app.ts'

test('a shared screen is received only while someone watches', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const room = roomName('Stream')
  await alice.createRoom(room)
  await bob.pickRoom(room)
  await bob.connected()
  await alice.shareScreen()

  await expect(bob.page.getByText(`${alice.name} is sharing their screen`)).toBeVisible()
  await bob.page.waitForTimeout(1500)
  expect((await bob.received('video')).frames).toBe(0)
  await expect(alice.page.getByRole('button', { name: 'Watching now: 0' })).toBeVisible()
  await bob.page.getByRole('button', { name: 'Watch stream' }).click()
  await bob.seesVideo()

  // Everyone in the room sees who is watching.
  for (const { page } of [alice, bob]) {
    await page.getByRole('button', { name: 'Watching now: 1' }).hover()
    await expect(page.getByRole('list', { name: 'Watching now' }).getByRole('listitem')).toHaveText([new RegExp(bob.name)])
    await page.mouse.move(0, 0)
  }

  // Its own window, and back.
  await bob.page.locator('video').hover()
  const [popup] = await Promise.all([bob.page.waitForEvent('popup'), bob.page.getByRole('button', { name: 'Open in its own window' }).click()])
  await expect(popup.locator('video')).toBeVisible()
  await bob.seesVideo()
  await expect(bob.page.getByText('Playing in its own window')).toBeVisible()
  await popup.locator('video').hover()
  await popup.getByRole('button', { name: 'Back to this window' }).click()
  await expect(bob.page.locator('video')).toBeVisible()
  await bob.seesVideo()

  await bob.page.locator('video').hover()
  await bob.page.getByRole('button', { name: 'Stop watching' }).click()
  await expect(bob.page.getByRole('button', { name: 'Watch stream' })).toBeVisible()
  await expect(alice.page.getByRole('button', { name: 'Watching now: 0' })).toBeVisible()
  await bob.page.waitForTimeout(1500)
  const { frames } = await bob.received('video')
  await bob.page.waitForTimeout(1500)
  expect((await bob.received('video')).frames).toBe(frames)
})

test('the camera, plain and with a blurred background', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const requests: string[] = []
  alice.page.context().on('request', (request) => requests.push(request.url()))
  const room = roomName('Camera')
  await alice.createRoom(room)
  await bob.pickRoom(room)
  await bob.connected()
  const camera = alice.page.getByRole('navigation').getByRole('button', { name: 'Camera', exact: true })
  await camera.click()
  await bob.seesVideo()

  await alice.openSettings('Video')
  await alice.page.getByText('Blurred').click()
  await alice.page.keyboard.press('Escape')
  // A processed track has no device behind it.
  await expect
    .poll(() => alice.page.evaluate(() => ((document.querySelector('video')?.srcObject as MediaStream | null)?.getVideoTracks()[0]?.getSettings().deviceId ?? '')), { timeout: 40_000 })
    .not.toMatch(/^[0-9a-f]{64}$/)
  await expect(alice.page.getByText('Could not turn on the camera')).toHaveCount(0)
  await bob.seesVideo()
  // Segmentation must not talk to anyone but our own server.
  expect(requests.filter((url) => !/^(http:\/\/localhost:8099\/|blob:|data:)/.test(url))).toEqual([])
})

test('a stream that has no picture yet says so instead of staying black', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const wire = await tapWire(bob.page)
  const room = roomName('Loading')
  await alice.createRoom(room)
  await bob.pickRoom(room)
  await bob.connected()
  await alice.shareScreen()

  // ClientFrame.set_views: without it the server sends no video.
  wire.hold(9)
  await bob.page.getByRole('button', { name: 'Watch stream' }).click()
  const loading = bob.page.getByText(`Loading ${alice.name}'s stream…`)
  await expect(loading).toBeVisible()
  await expect(bob.page.getByText('No picture yet.', { exact: false })).toBeVisible()
  wire.release()
  await bob.seesVideo()
  await expect(loading).toHaveCount(0)
})
