import { expect, roomName, test } from '../app.ts'

test('an encrypted room is joined with its link, and media can be decrypted', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  const room = roomName('Secret')
  await alice.createRoom(room, { encrypted: true })
  await expect(alice.page.getByText('End-to-end encrypted')).toBeVisible()
  const link = alice.page.url()
  expect(link).toMatch(/\/app\/[A-Za-z0-9]{6}#k=[A-Za-z0-9_-]{22}$/)

  // From the list there is no key: a wrong one is refused, the link works.
  await bob.pickRoom(room)
  const invite = bob.page.getByLabel('Invite link')
  await invite.fill(link.replace(/k=.*/, `k=${'A'.repeat(22)}`))
  await bob.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await expect(bob.page.getByText('This link does not have the key of this room.')).toBeVisible()
  await invite.fill(link)
  await bob.page.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await bob.connected()
  await Promise.all([alice.talk(), bob.talk()])
  await Promise.all([alice.hears(), bob.hears()])

  await alice.shareScreen()
  await bob.page.getByRole('button', { name: 'Watch stream' }).click()
  await bob.seesVideo()
  expect((await bob.received('video')).codecs).toEqual(['video/H264'])
})
