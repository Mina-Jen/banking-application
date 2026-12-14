import { randomUUID } from 'node:crypto'
import { expect, type APIRequestContext, type Page } from '@playwright/test'

/**
 * Shared steps for the browser specs.
 *
 * Every run creates its own users so tests never collide with the previous
 * run's rows in `banking_e2e`, and so a failure never leaves a name that the
 * next run would find taken. Account numbers are not invented here: the backend
 * assigns them, so `openAccount` returns the one it handed out.
 *
 * Every sign-in is two steps now, so the helpers read the mailed code from the
 * e2e mailbox endpoint (`/__e2e/mailbox/{email}/latest`) that exists only under
 * the `e2e` Spring profile. It is called on the backend directly rather than
 * through the Vite dev server, so the endpoint is never proxied by the app.
 */

const BACKEND_URL =
  process.env.E2E_BACKEND_URL ??
  `http://localhost:${Number(process.env.E2E_BACKEND_PORT ?? 18081)}`

export const PASSWORD = 'e2e-password-123'

/** Matches the alert the dashboard shows after an account is opened. */
const OPENED = /^Account (\d{11}) opened with /

/** A username that satisfies the backend's lowercase pattern. */
export function uniqueUser(): string {
  return `e2e.${randomUUID().replace(/-/g, '').slice(0, 10)}`
}

/** The address a test user registers with; no mail server is involved. */
export function emailFor(username: string): string {
  return `${username}@e2e.sinag.test`
}

/** The code from the most recent email sent to `email`. */
export async function mailboxCode(request: APIRequestContext, email: string): Promise<string> {
  const response = await request.get(
    `${BACKEND_URL}/__e2e/mailbox/${encodeURIComponent(email)}/latest`,
  )
  expect(response.ok(), `no code was mailed to ${email} (HTTP ${response.status()})`).toBe(true)
  const body = (await response.json()) as { code: string }
  return body.code
}

/** Types the whole code into the code screen; focus advances by itself. */
export async function enterCode(page: Page, code: string): Promise<void> {
  await page.getByLabel('Digit 1').focus()
  await page.keyboard.type(code)
}

/**
 * Registers, confirms the emailed code, and lands on the dashboard already
 * signed in. Returns the address so a later sign-in can read its code.
 */
export async function register(page: Page, username: string): Promise<{ email: string }> {
  const email = emailFor(username)

  await page.goto('/register')
  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Register' }).click()

  // Registration creates the account but leaves it unverified; the same code
  // screen signs the new customer in.
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible()
  await enterCode(page, await mailboxCode(page.request, email))
  await page.getByRole('button', { name: 'Verify code' }).click()

  await expect(page.getByRole('heading', { name: 'Your accounts' })).toBeVisible()
  return { email }
}

/** Signs in through the two-step form: password, then the mailed code. */
export async function signIn(
  page: Page,
  username: string,
  email: string,
  password: string = PASSWORD,
): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible()
  await enterCode(page, await mailboxCode(page.request, email))
  await page.getByRole('button', { name: 'Verify code' }).click()
}

/**
 * Registers and confirms over HTTP, returning the token pair. API-level tests
 * use this instead of the pages, so a change to the sign-in UI cannot make a
 * limiter test fail for the wrong reason.
 */
export async function apiRegister(
  request: APIRequestContext,
  username: string,
): Promise<{ email: string; accessToken: string; refreshToken: string }> {
  const email = emailFor(username)
  const registered = await request.post('/api/auth/register', {
    data: { username, email, password: PASSWORD },
  })
  expect(registered.status()).toBe(202)

  const verified = await request.post('/api/auth/otp/verify', {
    data: {
      challengeId: (await registered.json()).challengeId,
      code: await mailboxCode(request, email),
    },
  })
  expect(verified.status()).toBe(200)
  return { email, ...(await verified.json()) }
}

/** The same two-step sign-in over HTTP. */
export async function apiSignIn(
  request: APIRequestContext,
  username: string,
  email: string,
  password: string = PASSWORD,
): Promise<{ accessToken: string; refreshToken: string }> {
  const login = await request.post('/api/auth/login', {
    data: { username, password },
  })
  expect(login.status()).toBe(200)

  const verified = await request.post('/api/auth/otp/verify', {
    data: {
      challengeId: (await login.json()).challengeId,
      code: await mailboxCode(request, email),
    },
  })
  expect(verified.status()).toBe(200)
  return verified.json()
}

/**
 * Opens an account through the dashboard form and returns the number the bank
 * assigned for it. The section is scoped because an administrator also gets a
 * dashboard "Account number" field for lookups, and the two labels would
 * otherwise collide.
 */
export async function openAccount(
  page: Page,
  account: { name: string; deposit: string },
): Promise<string> {
  await page.getByRole('button', { name: 'Open an account' }).click()
  const panel = page.locator('section[aria-labelledby="open-account-heading"]')

  // A customer has no way to offer a number, so no request of theirs can be
  // told apart from a collision on a number that already exists.
  await expect(panel.getByLabel('Account number', { exact: true })).toHaveCount(0)

  await panel.getByLabel('Account holder name', { exact: true }).fill(account.name)
  await panel.getByLabel('Opening deposit', { exact: true }).fill(account.deposit)
  await panel.getByRole('button', { name: 'Open account' }).click()

  const notice = page.getByText(OPENED)
  await expect(notice).toBeVisible()

  const assigned = OPENED.exec((await notice.textContent()) ?? '')
  if (assigned === null) {
    throw new Error(`The alert did not carry an assigned number: ${await notice.textContent()}`)
  }
  return assigned[1]
}

/** Follows the row's Manage link and waits for the account page. */
export async function manageAccount(
  page: Page,
  accountNumber: string,
  accountName: string,
): Promise<void> {
  // The card face masks the number; its data attribute gives tests a stable
  // machine-readable identity without exposing the number as visible text.
  const row = page.locator(`li[data-account-number="${accountNumber}"]`)
  await row.getByRole('link', { name: 'Manage' }).click()

  await expect(page).toHaveURL(new RegExp(`/accounts/${accountNumber}$`))
  await expect(page.getByRole('heading', { name: accountName })).toBeVisible()
}
