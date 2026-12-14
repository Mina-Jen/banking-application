import { expect, test } from '@playwright/test'
import {
  enterCode,
  mailboxCode,
  register,
  signIn,
  uniqueUser,
} from './helpers'

const NEW_PASSWORD = 'e2e-new-password-456'

/**
 * The whole recovery path in a browser: ask for a code, set a new password,
 * then sign in with it. The old password must stop working, which is why the
 * last step is a real sign-in rather than an assertion on the API.
 */
test('a customer resets a forgotten password and signs in with the new one', async ({ page }) => {
  const username = uniqueUser()
  const { email } = await register(page, username)
  await page.getByRole('button', { name: 'Sign out' }).click()

  await page.goto('/login')
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page).toHaveURL(/\/forgot-password$/)

  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Send reset code' }).click()

  // The answer is identical whether or not the address has an account.
  await expect(page).toHaveURL(/\/reset-password$/)
  await expect(
    page.getByText('If that address has an account, a six-digit code is on its way.'),
  ).toBeVisible()
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email)

  await enterCode(page, await mailboxCode(page.request, email))
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
  await page.getByLabel('Repeat new password', { exact: true }).fill(NEW_PASSWORD)
  await page.getByRole('button', { name: 'Set new password' }).click()

  // No auto-login: the success notice sends the customer back to the form.
  await expect(page).toHaveURL(/\/login$/)
  await expect(
    page.getByText('Your password was changed. Sign in with the new one.'),
  ).toBeVisible()

  await signIn(page, username, email, NEW_PASSWORD)
  await expect(page.getByRole('heading', { name: 'Your accounts' })).toBeVisible()
})

test('a wrong reset code is refused without touching the password', async ({ page }) => {
  const username = uniqueUser()
  const { email } = await register(page, username)
  await page.getByRole('button', { name: 'Sign out' }).click()

  await page.goto('/forgot-password')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Send reset code' }).click()
  await expect(page).toHaveURL(/\/reset-password$/)

  await enterCode(page, '000000')
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
  await page.getByLabel('Repeat new password', { exact: true }).fill(NEW_PASSWORD)
  await page.getByRole('button', { name: 'Set new password' }).click()

  // 400 is the same answer for a wrong, expired or used code.
  await expect(page.getByRole('alert')).toHaveText('Invalid or expired code.')
  await expect(page.getByLabel('Digit 1')).toHaveValue('')
  await expect(page).toHaveURL(/\/reset-password$/)

  // The old password is untouched.
  await signIn(page, username, email)
  await expect(page.getByRole('heading', { name: 'Your accounts' })).toBeVisible()
})
