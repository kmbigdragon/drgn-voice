import { expect, roomName, test, type User } from '../app.ts'

test('a room with a password, and voices going both ways', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const room = roomName('Locked')
  await alice.createRoom(room, { password: 'secret' })
  await bob.pickRoom(room)
  await bob.page.getByRole('textbox', { name: 'Room password' }).fill('nope')
  await bob.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await expect(bob.page.getByText('Wrong room password.')).toBeVisible()
  await bob.page.getByRole('textbox', { name: 'Room password' }).fill('secret')
  await bob.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await bob.connected()
  await Promise.all([alice.talk(), bob.talk()])
  await Promise.all([alice.hears(), bob.hears()])
})

test('an invite link opens the room', async ({ user }) => {
  const alice = await user('Alice')
  await alice.createRoom(roomName('Invite'))
  await expect(alice.page).toHaveURL(/\/app\/[A-Za-z0-9]{6}$/)
  const bob = await user('Bob', { path: new URL(alice.page.url()).pathname })
  await expect(bob.page.getByText('You were invited to this room.')).toBeVisible()
  const app = bob.page.getByRole('link', { name: 'Open in the desktop app' })
  await expect(app).toHaveAttribute('href', /^drgn:\/\/join\/[A-Za-z0-9]{6}$/)
  await bob.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await bob.connected()
})

test('the owner limits, mutes, hands over and removes', async ({ user }) => {
  const [alice, bob, carol] = [await user('Alice'), await user('Bob'), await user('Carol')]
  const room = roomName('Owned')
  await alice.createRoom(room, { limit: 2 })
  await bob.pickRoom(room)
  await bob.connected()
  await carol.pickRoom(room)
  await expect(carol.page.getByText('This room is full.')).toBeVisible()

  const manage = async (owner: User, member: User) => {
    await owner.page.getByRole('navigation').getByRole('button', { name: member.name }).click()
  }
  await manage(alice, bob)
  await alice.page.getByRole('button', { name: 'Mute for everyone' }).click()
  await expect(bob.page.getByText('The room owner muted you. Nobody can hear you for now.')).toBeVisible()
  await alice.page.getByRole('button', { name: 'Allow to speak again' }).click()
  await expect(bob.page.getByText('You can speak again.')).toBeVisible()
  await bob.talk()
  await alice.hears()

  await alice.page.getByRole('button', { name: 'Make room owner' }).click()
  await alice.page.getByRole('button', { name: 'Make room owner' }).click()
  await expect(bob.page.getByText('You are now the owner of this room.')).toBeVisible()
  await expect(alice.page.getByRole('button', { name: 'Mute for everyone' })).toHaveCount(0)

  await manage(bob, alice)
  await bob.page.getByRole('button', { name: 'Remove from room' }).click()
  await bob.page.getByRole('button', { name: 'Remove from room' }).click()
  await expect(alice.page.getByText('Removed from the room')).toBeVisible()
  await alice.pickRoom(room)
  await expect(alice.page.getByText('The owner removed you from this room.')).toBeVisible()
})

test('media goes through the relay when nothing else gets through', async ({ user }) => {
  const [alice, bob] = [await user('Alice', { relayOnly: true }), await user('Bob', { relayOnly: true })]
  const room = roomName('Relayed')
  await alice.createRoom(room)
  await bob.pickRoom(room)
  await bob.connected()
  await bob.talk()
  await alice.hears()
})

// A server behind a router without an open port has to call the browser. That
// it gets through is tested in the backend (internal/sfu/reach_test.go), with
// emulated routers; this is the browser's part in it.
test('the browser tells the server where to call it, for both connections', async ({ user }) => {
  const alice = await user('Alice')
  const told = { publisher: 0, subscriber: 0 }
  alice.page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      const frame = Buffer.from(payload)
      // ClientFrame.ice_candidates, field 14. Subscriber is its field 1.
      if (frame[0] !== ((14 << 3) | 2) || !frame.includes('candidate:')) return
      const body = frame[1] < 128 ? 2 : 3
      told[frame[body] === 1 << 3 ? 'subscriber' : 'publisher']++
    }),
  )
  await alice.page.reload()
  await alice.createRoom(roomName('Called'))
  await alice.connected()
  await expect.poll(() => told.publisher > 0 && told.subscriber > 0).toBe(true)
})
