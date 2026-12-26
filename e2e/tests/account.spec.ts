import { createHmac } from 'node:crypto'
import { expect, PASSWORD, test } from '../app.ts'
import { codeFor } from '../server.ts'

/** The code an authenticator app shows (RFC 6238). */
function totp(secret: string, at = Date.now()): string {
  const bits = [...secret.replace(/\s|=/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac('sha1', key).update(counter).digest()
  const offset = mac.at(-1)! & 15
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

test('sign up with a verified email', async ({ visitor }) => {
  const page = await visitor()
  const email = `signup-${Date.now()}@example.com`
  await page.goto('/app')
  await page.getByRole('button', { name: 'Sign up' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Display name').fill('Newcomer')
  await page.getByRole('textbox', { name: 'Password' }).fill('weak')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page.getByText('The password does not meet every requirement')).toBeVisible()
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page.getByText('Check your email')).toBeVisible()
  await page.keyboard.type(await codeFor(email))
  await expect(page.getByText('Hello, Newcomer')).toBeVisible()
})

test('reset a forgotten password', async ({ user, visitor }) => {
  const { name, email } = await user('Forgetful')
  const page = await visitor()
  await page.goto('/app')
  await page.getByRole('button', { name: 'Forgot your password?' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send code' }).click()
  await expect(page.getByText('a 6-digit code was sent to')).toBeVisible()
  await expect.poll(() => codeFor(email)).toMatch(/\d{6}/)
  await page.waitForTimeout(300)
  await page.keyboard.type(await codeFor(email))
  await page.getByRole('textbox', { name: 'New password' }).fill('An0ther!pass')
  await page.getByRole('button', { name: 'Set password and sign in' }).click()
  await expect(page.getByText(`Hello, ${name}`)).toBeVisible()
})

test('two-step sign-in, from setup to turning it off', async ({ user, visitor }) => {
  const { page, name, email } = await user('Careful')
  const dialog = page.getByRole('dialog')
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('tab', { name: 'Security' }).click()
  await dialog.getByRole('button', { name: 'Turn on' }).click()
  await dialog.getByRole('textbox', { name: 'Current password' }).fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Turn on' }).click()
  const secret = (await dialog.locator('code').textContent())!
  await expect(dialog.getByRole('img', { name: /Scan this/ })).toBeVisible()
  await dialog.getByLabel('Then enter the code it shows').fill(totp(secret))
  await dialog.getByRole('button', { name: 'Turn on' }).click()
  await expect(dialog.getByText('Save your recovery codes')).toBeVisible()
  const [recovery] = await dialog.locator('[data-recovery-codes] span').allTextContents()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog.getByText('Two-step sign-in is on.')).toBeVisible()

  // Another device needs the code; a recovery code works once.
  const other = await visitor()
  await other.goto('/app')
  await other.getByLabel('Email').fill(email)
  await other.getByRole('textbox', { name: 'Password' }).fill(PASSWORD)
  await other.getByRole('button', { name: 'Sign in' }).click()
  await other.getByLabel('Code').fill('000000')
  await other.getByRole('button', { name: 'Sign in' }).click()
  await expect(other.getByText(/^Wrong code\. Codes change/)).toBeVisible()
  await other.getByLabel('Code').fill(recovery)
  await other.getByRole('button', { name: 'Sign in' }).click()
  await expect(other.getByText(`Hello, ${name}`)).toBeVisible()

  await dialog.getByRole('button', { name: 'Turn off' }).click()
  await dialog.getByRole('textbox', { name: 'Current password' }).fill(PASSWORD)
  await dialog.getByLabel('Code from the app, or a recovery code').fill(recovery)
  await dialog.getByRole('button', { name: 'Turn off' }).click()
  await expect(dialog.getByText(/^Wrong code\. Codes change/)).toBeVisible()
  // The code used for the setup does not work a second time, so take the next one.
  await dialog.getByLabel('Code from the app, or a recovery code').fill(totp(secret, Date.now() + 30_000))
  await dialog.getByRole('button', { name: 'Turn off' }).click()
  await expect(page.getByText('Two-step sign-in is off.')).toBeVisible()
})

test('change password and email, sign out other devices, delete the account', async ({ user, visitor }) => {
  const { page, email } = await user('Mover')
  const other = await visitor()
  const signIn = await other.request.post('/api/auth/login', { data: { email, password: PASSWORD } })
  expect(signIn.ok()).toBe(true)
  const dialog = page.getByRole('dialog')
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('tab', { name: 'Security' }).click()

  await expect(dialog.getByText('This device')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Sign out all other devices' }).click()
  await expect(page.getByText('All other devices were signed out.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0)

  await dialog.getByRole('button', { name: 'Change password' }).click()
  await dialog.getByRole('textbox', { name: 'Current password' }).fill('Wr0ng!pass')
  await dialog.getByRole('textbox', { name: 'New password' }).fill('An0ther!pass')
  await dialog.getByRole('button', { name: 'Change password' }).click()
  await expect(dialog.getByText('This is not your current password.')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Current password' }).fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByText('Password changed.')).toBeVisible()

  const newEmail = `moved-${email}`
  await dialog.getByRole('button', { name: 'Change email' }).click()
  await dialog.getByLabel('New email').fill(newEmail)
  await dialog.getByRole('textbox', { name: 'Current password' }).fill('An0ther!pass')
  await dialog.getByRole('button', { name: 'Send code' }).click()
  await expect(dialog.getByText(`Enter the code sent to ${newEmail}.`)).toBeVisible()
  await dialog.getByLabel('Code').fill(await codeFor(newEmail))
  await dialog.getByRole('button', { name: 'Change email' }).click()
  await expect(dialog.getByText(newEmail, { exact: true })).toBeVisible()

  await dialog.getByRole('button', { name: 'Delete account' }).click()
  await dialog.getByRole('textbox', { name: 'Current password' }).fill('An0ther!pass')
  await dialog.getByRole('button', { name: 'Delete my account' }).click()
  await expect(page.getByText('Your account was deleted.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  const gone = await other.request.post('/api/auth/login', { data: { email: newEmail, password: 'An0ther!pass' } })
  expect(gone.status()).toBe(401)
})
