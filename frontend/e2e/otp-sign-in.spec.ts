import { expect, test } from '@playwright/test'
import {
  enterCode,
  mailboxCode,
  PASSWORD,
  register,
  signIn,
  uniqueUser,
} from './helpers'

/**
 * The two-step sign-in, end to end: the password earns a challenge, the code
 * mailed to the account's address earns the session. Every test here starts
 * from a real registered customer in the real `banking_e2e` schema.
 */

/** Registers a customer, signs them out, and leaves the login page open. */
async function signedOutCustomer(page: import('@playwright/test').Page) {
  const username = uniqueUser()
  const { email } = await register(page, username)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  return { username, email }
}

test('a customer signs in with the code mailed to their address', async ({ page }) => {
  const { username, email } = await signedOutCustomer(page)

  await signIn(page, username, email)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Your accounts' })).toBeVisible()
})

test('a wrong code is refused and the right one still works', async ({ page }) => {
  const { username, email } = await signedOutCustomer(page)

  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible()

  await enterCode(page, '000000')
  await page.getByRole('button', { name: 'Verify code' }).click()

  // 400 is the one answer for a wrong, expired or spent code.
  await expect(page.getByRole('alert')).toHaveText('Invalid or expired code.')
  await expect(page.getByLabel('Digit 1')).toHaveValue('')

  // The failed attempt does not burn the challenge, so the mailed code works.
  await enterCode(page, await mailboxCode(page.request, email))
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('heading', { name: 'Your accounts' })).toBeVisible()
})

test('a resend waits out the cooldown and replaces the old code', async ({ page }) => {
  // The backend's resend cooldown is 30 seconds, so this test is slower than
  // the rest.
  test.setTimeout(90_000)
  const { username, email } = await signedOutCustomer(page)

  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  const firstCode = await mailboxCode(page.request, email)
  // The button counts down until the cooldown is over.
  await expect(page.getByRole('button', { name: /^Resend in \d+s$/ })).toBeDisabled()

  const resend = page.getByRole('button', { name: 'Resend code' })
  await expect(resend).toBeEnabled({ timeout: 35_000 })
  await resend.click()
  await expect(
    page.getByText('A new code is on its way. The previous code no longer works.'),
  ).toBeVisible()

  // Resending retires the previous code.
  await enterCode(page, firstCode)
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('alert')).toHaveText('Invalid or expired code.')

  await enterCode(page, await mailboxCode(page.request, email))
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('heading', { name: 'Your accounts' })).toBeVisible()
})

test('the code screen can go back to the password form', async ({ page }) => {
  const { username, email } = await signedOutCustomer(page)

  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible()
  // The mail has been sent; the code is simply not used.
  expect(await mailboxCode(page.request, email)).toMatch(/^\d{6}$/)

  await page.getByRole('button', { name: 'Use a different account' }).click()
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue(username)
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toHaveCount(0)
})
