import { expect, test } from '@playwright/test'
import { enterCode, mailboxCode } from './helpers'

const ADMIN_USERNAME = 'admin'
const ADMIN_PASSWORD = 'e2e-admin-password'
const ADMIN_EMAIL = 'admin@sinag.test'

/**
 * The admin is created from the environment when the backend boots, with the
 * address already trusted. An operator signs in the same two steps as everyone
 * else: password, then a code. A successful admin sign-in lands on the
 * operations overview rather than a customer's account list.
 */
test('an admin signs in with a mailed code', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username', { exact: true }).fill(ADMIN_USERNAME)
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible()
  await enterCode(page, await mailboxCode(page.request, ADMIN_EMAIL))
  await page.getByRole('button', { name: 'Verify code' }).click()

  await expect(page.getByRole('heading', { name: 'System overview' })).toBeVisible()
  await expect(page.getByText('Bank operations')).toBeVisible()
})
