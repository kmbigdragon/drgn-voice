// Rooms that are not listed, and people who are not there. The 15 minutes
// themselves are tested in the backend (internal/gateway/room_test.go).

import { expect, roomName, tapWire, test } from '../app.ts'

const ACTIVE = 19
const INACTIVITY_WARNING = 17
const EVICTED = 14

test('a hidden room is found by its code only, until the owner shows it', async ({ user }) => {
  const [alice, bob, carol] = [await user('Alice'), await user('Bob'), await user('Carol')]
  const room = roomName('Hidden')
  await alice.createRoom(room, { hidden: true })
  const code = new URL(alice.page.url()).pathname.split('/').pop()!
  const inList = (page: typeof bob.page) => page.getByRole('navigation').getByRole('button', { name: room })
  await expect(inList(alice.page)).toBeVisible()
  await expect(inList(bob.page)).toHaveCount(0)

  const field = bob.page.getByPlaceholder(/code/i).first()
  await field.fill('zzzzzz')
  await field.press('Enter')
  await expect(bob.page.getByText('No open room has this code')).toBeVisible()
  await field.fill(code)
  await field.press('Enter')
  await bob.connected()
  await expect(inList(bob.page)).toBeVisible()
  await expect(inList(carol.page)).toHaveCount(0)
  // Only the owner decides.
  await expect(bob.page.getByRole('button', { name: 'Room settings' })).toHaveCount(0)

  await alice.page.getByRole('button', { name: 'Room settings' }).click()
  await alice.page.getByRole('switch', { name: 'Hidden room' }).click({ force: true })
  await expect(inList(carol.page)).toBeVisible()
  await alice.page.getByRole('switch', { name: 'Hidden room' }).click({ force: true })
  await expect(inList(carol.page)).toHaveCount(0)
  await expect(inList(bob.page)).toBeVisible()
})

test('the invite link of a hidden room works', async ({ user }) => {
  const alice = await user('Alice')
  await alice.createRoom(roomName('Secret'), { hidden: true })
  const bob = await user('Bob', { path: new URL(alice.page.url()).pathname })
  await bob.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await bob.connected()
})

test('taking out people who are away is on, and can be turned off', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const room = roomName('Away')
  await alice.createRoom(room)
  await alice.page.getByRole('button', { name: 'Room settings' }).click()
  const setting = alice.page.getByRole('switch', { name: 'Take out people who are away' })
  await expect(setting).toBeChecked()
  await setting.click({ force: true })
  await expect(setting).not.toBeChecked()

  // The room remembers it: the next owner finds it off.
  await bob.pickRoom(room)
  await bob.connected()
  await alice.page.getByRole('button', { name: 'Leave' }).first().click()
  await bob.page.getByRole('button', { name: 'Room settings' }).click()
  await expect(bob.page.getByRole('switch', { name: 'Take out people who are away' })).not.toBeChecked()
})

test('someone away is asked first, and finds the way back afterwards', async ({ user }) => {
  const alice = await user('Alice')
  const wire = await tapWire(alice.page)
  const room = roomName('Asleep')
  await alice.createRoom(room)
  const question = alice.page.getByText('Are you still there?')

  wire.pretend(INACTIVITY_WARNING, [1 << 3, 60])
  await expect(question).toBeVisible()
  const before = wire.sent.filter((field) => field === ACTIVE).length
  await alice.page.getByRole('button', { name: 'I am here' }).click()
  await expect(question).toHaveCount(0)
  expect(wire.sent.filter((field) => field === ACTIVE).length).toBeGreaterThan(before)

  // Any key will do as well.
  wire.pretend(INACTIVITY_WARNING, [1 << 3, 60])
  await expect(question).toBeVisible()
  await alice.page.keyboard.press('Shift')
  await expect(question).toHaveCount(0)

  wire.pretend(EVICTED, [2 << 3, 3])
  await expect(alice.page.getByText('You were away')).toBeVisible()
  await alice.page.getByRole('button', { name: 'Go back' }).click()
  await alice.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await alice.connected()
  await expect(alice.page.getByText('You were away')).toHaveCount(0)
})

test('a room shows how long it has been open, whatever the clock of the computer says', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  // Three hours fast.
  await bob.page.addInitScript(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 3 * 3_600_000
  })
  await bob.page.reload()
  const room = roomName('Clock')
  await alice.createRoom(room)
  const card = bob.page.getByRole('main').getByRole('button', { name: room })
  await expect(card.getByRole('timer')).toHaveText(/^0:\d\d$/)
  await bob.pickRoom(room)
  await bob.connected()
  // In the list of rooms and on top of the room.
  for (const { page } of [alice, bob]) {
    const listed = page.getByRole('navigation').getByRole('button', { name: room })
    for (const place of [listed, page.getByRole('main')]) {
      await expect(place.getByRole('timer')).toHaveText(/^0:(0[5-9]|[1-5]\d)$/)
    }
  }
})

test('a page that stayed open brings in the new version of the app', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const update = async (page: typeof alice.page) => {
    const wire = await tapWire(page)
    await expect(page.getByRole('heading', { name: 'Voice rooms' })).toBeVisible()
    await page.evaluate(() => Object.assign(window, { old: true }))
    // What the page asks for while it runs, but not the page itself.
    await page.route('**/app', (route) =>
      route.request().isNavigationRequest() ? route.continue() : route.fulfill({ contentType: 'text/html', body: '<script type="module" src="/assets/index-new.js"></script>' }),
    )
    return wire
  }
  const isOld = (page: typeof alice.page) => page.evaluate(() => 'old' in window)
  const wires = [await update(alice.page), await update(bob.page)]
  const room = roomName('Update')
  await alice.createRoom(room)
  // The room would close without anyone in it.
  const carol = await user('Carol')
  await carol.pickRoom(room)
  await carol.connected()
  for (const wire of wires) wire.drop()

  // Nothing is lost by it in the lobby, so it just happens. In a room it is up to the user.
  await expect.poll(() => isOld(bob.page).catch(() => true), { timeout: 20_000 }).toBe(false)
  await expect(alice.page.getByText('drgn voice was just updated')).toBeVisible()
  await alice.connected()
  expect(await isOld(alice.page)).toBe(true)
  await alice.page.getByRole('button', { name: 'Reload' }).click()
  await expect.poll(() => isOld(alice.page).catch(() => true)).toBe(false)
})
