import { expect, roomName, test } from '../app.ts'

test('voices get through where media connections do not, and only voices', async ({ user }) => {
  const [alice, bob] = [await user('Alice', { mediaBlocked: true }), await user('Bob')]
  const room = roomName('Tunnel')
  await bob.createRoom(room)
  await alice.pickRoom(room)
  await alice.voiceOnly()
  await expect(alice.page.getByText('Only voices for now')).toBeVisible()
  await expect(alice.page.getByRole('navigation').getByRole('button', { name: 'Camera', exact: true })).toBeDisabled()

  // One side at a time, or each could be hearing nothing but its own beep.
  await alice.talk()
  await bob.hears()
  await bob.playsVoice()
  await alice.page.keyboard.up('KeyV')
  await bob.talk()
  await alice.playsVoice()
  expect((await alice.received('audio')).bytes).toBe(0)

  await bob.shareScreen()
  await expect(alice.page.getByText(`${bob.name} is sharing their screen`)).toBeVisible()
})

test('two people without media connections hear each other, encrypted', async ({ user }) => {
  const [alice, bob] = [await user('Alice', { mediaBlocked: true }), await user('Bob', { mediaBlocked: true })]
  await alice.page.getByRole('button', { name: 'Create room' }).first().click()
  const form = alice.page.getByRole('dialog')
  await form.getByLabel('Room name').fill(roomName('Sealed'))
  await form.getByRole('switch', { name: 'End-to-end encryption' }).check({ force: true })
  await form.getByRole('button', { name: 'Create and join' }).click()
  await alice.voiceOnly()
  await bob.page.goto('/')
  await bob.page.goto(alice.page.url())
  await bob.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await bob.voiceOnly()
  await alice.talk()
  await bob.playsVoice()
  await alice.page.keyboard.up('KeyV')
  await bob.talk()
  await alice.playsVoice()
})

test('the tunnel gives way to a media connection as soon as there is one', async ({ user }) => {
  test.setTimeout(90_000)
  const [alice, bob] = [await user('Alice', { mediaBlocked: true }), await user('Bob')]
  const room = roomName('Back')
  await bob.createRoom(room)
  await alice.pickRoom(room)
  await alice.voiceOnly()
  await alice.page.evaluate(() => Object.assign(window, { mediaBlocked: false }))
  // The attempt that cannot succeed has to end first, then comes the next one.
  await expect(alice.page.getByText('Voice connected')).toBeVisible({ timeout: 40_000 })
  await bob.talk()
  await alice.hears()
  await alice.playsVoice()
})

test('viewers are told when a presenter is down to voices, and see the stream again afterwards', async ({ user }) => {
  test.setTimeout(90_000)
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const room = roomName('Cut off')
  await alice.createRoom(room)
  await bob.pickRoom(room)
  await bob.connected()
  await alice.shareScreen()
  await bob.page.getByRole('button', { name: 'Watch stream' }).click()
  await bob.seesVideo()

  await alice.page.evaluate(() => {
    const state = Object.assign(window as unknown as { connections: RTCPeerConnection[] }, { mediaBlocked: true })
    for (const connection of state.connections) {
      connection.close()
      // Closing a connection oneself is not announced, but losing it is.
      connection.dispatchEvent(new Event('connectionstatechange'))
    }
  })
  await alice.voiceOnly()
  await expect(bob.page.getByText(`The network of ${alice.name} only lets voices through right now`, { exact: false })).toBeVisible()
  await expect(bob.page.locator('video')).toHaveCount(0)

  await alice.page.evaluate(() => Object.assign(window, { mediaBlocked: false }))
  await expect(alice.page.getByText('Voice connected')).toBeVisible({ timeout: 40_000 })
  await bob.seesVideo()
})
