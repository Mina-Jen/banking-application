import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from './LoginPage'
import { ApiError } from '../api/errors'
import type { OtpChallenge } from '../api/types'

const auth = vi.hoisted(() => ({
  isAuthenticated: false,
  signIn: vi.fn<(username: string, password: string) => Promise<OtpChallenge>>(),
  verifyCode: vi.fn<(challengeId: string, code: string) => Promise<void>>(),
  resendCode: vi.fn<(challengeId: string) => Promise<{ expiresAt: string; resendAvailableAt: string }>>(),
}))

vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))

/** A challenge with live deadlines relative to the current clock. */
function challenge(overrides: Partial<OtpChallenge> = {}): OtpChallenge {
  return {
    status: 'OTP_REQUIRED',
    challengeId: 'challenge-1',
    maskedEmail: 'a***e@example.test',
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 30_000).toISOString(),
    ...overrides,
  }
}

function renderLogin(state?: { from?: string; notice?: string }) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<p>Dashboard</p>} />
        <Route path="/accounts/123" element={<p>Account 123</p>} />
        <Route path="/register" element={<p>Register page</p>} />
        <Route path="/forgot-password" element={<p>Forgot password page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return {
    username: screen.getByLabelText('Username'),
    password: screen.getByLabelText('Password') as HTMLInputElement,
    submit: () => screen.getByRole('button', { name: /^Sign(ing)? in/ }),
  }
}

/** Fills the credentials form and waits for the code screen. */
async function reachCodeStep(user: ReturnType<typeof userEvent.setup>, from?: string) {
  const fields = renderLogin(from ? { from } : undefined)
  auth.signIn.mockResolvedValue(challenge())
  await user.type(fields.username, 'alice')
  await user.type(fields.password, 'alice-pass-123')
  await user.click(fields.submit())
  await screen.findByRole('heading', { name: 'Enter your code' })
  return fields
}

function typeCode(user: ReturnType<typeof userEvent.setup>, code: string) {
  return user.type(screen.getByLabelText('Digit 1'), code)
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('LoginPage', () => {
  beforeEach(() => {
    auth.isAuthenticated = false
    auth.signIn.mockReset()
    auth.verifyCode.mockReset()
    auth.resendCode.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps the names the browser tests rely on', () => {
    renderLogin()
    expect(screen.getByRole('heading', { name: 'BUKAS NA ABOT-KAMAY.' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Register' })).toHaveAttribute('href', '/register')
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    )
    expect(screen.getByText('Demo project. Not a licensed bank.')).toBeInTheDocument()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
  })

  it('flags both empty fields on submit, focuses the first, and sends nothing', async () => {
    const user = userEvent.setup()
    const { username, password, submit } = renderLogin()

    await user.click(submit())

    expect(auth.signIn).not.toHaveBeenCalled()
    expect(username).toHaveAccessibleDescription('Enter your username.')
    expect(password).toHaveAccessibleDescription('Enter your password.')
    expect(username).toHaveFocus()
  })

  it('does not judge a field the user has only passed through', async () => {
    const user = userEvent.setup()
    renderLogin()

    await user.tab()
    await user.tab()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('clears an inline error as soon as the field is filled', async () => {
    const user = userEvent.setup()
    const { username, submit } = renderLogin()

    await user.click(submit())
    await user.type(username, 'alice')
    expect(username).not.toHaveAttribute('aria-invalid')
  })

  it('exchanges the password for a mailed challenge and shows the masked address', async () => {
    const user = userEvent.setup()
    auth.signIn.mockResolvedValue(challenge())
    const { username, password, submit } = renderLogin({ from: '/accounts/123' })

    await user.type(username, '  alice ')
    await user.type(password, 'alice-pass-123')
    await user.click(submit())

    expect(auth.signIn).toHaveBeenCalledWith('alice', 'alice-pass-123')
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument()
    expect(screen.getByText('a***e@example.test')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verify code' })).toBeInTheDocument()
    // Nothing navigates until the code comes back.
    expect(screen.queryByText('Account 123')).not.toBeInTheDocument()
  })

  it('shows a busy "Signing in…" button while the password is checked', async () => {
    const user = userEvent.setup()
    const pending = deferred<OtpChallenge>()
    auth.signIn.mockReturnValue(pending.promise)
    const { username, password, submit } = renderLogin()

    await user.type(username, 'alice')
    await user.type(password, 'alice-pass-123')
    await user.click(submit())

    const busy = screen.getByRole('button', { name: 'Signing in…' })
    expect(busy).toBeDisabled()
    expect(busy).toHaveAttribute('aria-busy', 'true')

    pending.resolve(challenge())
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument()
  })

  it('reports a rejected login, clears the password, and does not flag the cleared field', async () => {
    const user = userEvent.setup()
    auth.signIn.mockRejectedValue(new ApiError(401, 'Unauthorized', 'Invalid username or password.'))
    const { username, password, submit } = renderLogin()

    await user.type(username, 'alice')
    await user.type(password, 'wrong-password')
    await user.click(submit())

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid username or password.')
    expect(password.value).toBe('')
    expect(password).not.toHaveAttribute('aria-invalid')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('adds the wait time to a 429', async () => {
    const user = userEvent.setup()
    auth.signIn.mockRejectedValue(
      new ApiError(429, 'Too Many Requests', 'Too many login attempts.', 300),
    )
    const { username, password, submit } = renderLogin()

    await user.type(username, 'alice')
    await user.type(password, 'alice-pass-123')
    await user.click(submit())

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many login attempts. Try again in 5 minutes.',
    )
  })

  it('verifies the code and returns to where the user was caught', async () => {
    const user = userEvent.setup()
    auth.verifyCode.mockResolvedValue()
    await reachCodeStep(user, '/accounts/123')

    await typeCode(user, '123456')
    await user.click(screen.getByRole('button', { name: 'Verify code' }))

    expect(auth.verifyCode).toHaveBeenCalledWith('challenge-1', '123456')
    expect(await screen.findByText('Account 123')).toBeInTheDocument()
  })

  it('rejects a short code without asking the backend', async () => {
    const user = userEvent.setup()
    await reachCodeStep(user)

    await typeCode(user, '123')
    await user.click(screen.getByRole('button', { name: 'Verify code' }))

    expect(auth.verifyCode).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the six-digit code from the email.')
  })

  it('shows the backend refusal for a wrong code and clears the boxes', async () => {
    const user = userEvent.setup()
    auth.verifyCode.mockRejectedValue(new ApiError(400, 'Bad Request', 'Invalid or expired code.'))
    await reachCodeStep(user)

    await typeCode(user, '000000')
    await user.click(screen.getByRole('button', { name: 'Verify code' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid or expired code.')
    expect(screen.getByLabelText('Digit 1')).toHaveValue('')
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument()
  })

  it('counts down to the next resend, then mails a replacement code', async () => {
    // user-event schedules its own delays with setTimeout, so the fake clock
    // has to keep ticking in real time or every keystroke would wait forever.
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    auth.signIn.mockResolvedValue(challenge())
    // Computed when the call lands, not when the test is set up: the test
    // jumps the clock forward 30 seconds before resending.
    auth.resendCode.mockImplementation(async () => ({
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      resendAvailableAt: new Date(Date.now() + 30_000).toISOString(),
    }))
    const { username, password, submit } = renderLogin()

    await user.type(username, 'alice')
    await user.type(password, 'alice-pass-123')
    await user.click(submit())
    // findBy/waitFor poll with real timers under Testing Library, so with fake
    // timers the async update is flushed by hand instead.
    await act(async () => {})
    expect(screen.getByRole('heading', { name: 'Enter your code' })).toBeInTheDocument()

    const waiting = screen.getByRole('button', { name: 'Resend in 30s' })
    expect(waiting).toBeDisabled()

    act(() => {
      vi.advanceTimersByTime(30_000)
    })

    const resend = screen.getByRole('button', { name: 'Resend code' })
    expect(resend).toBeEnabled()
    await act(async () => {
      await user.click(resend)
    })

    expect(auth.resendCode).toHaveBeenCalledWith('challenge-1')
    expect(screen.getByRole('status')).toHaveTextContent(
      'A new code is on its way. The previous code no longer works.',
    )
    expect(screen.getByRole('button', { name: 'Resend in 30s' })).toBeDisabled()
  })

  it('goes back to the password form and keeps the username', async () => {
    const user = userEvent.setup()
    await reachCodeStep(user)

    await user.click(screen.getByRole('button', { name: 'Use a different account' }))

    expect(await screen.findByLabelText('Username')).toHaveValue('alice')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.queryByRole('heading', { name: 'Enter your code' })).not.toBeInTheDocument()
  })

  it('refuses to verify an expired challenge and says so', async () => {
    const user = userEvent.setup()
    auth.signIn.mockResolvedValue(
      challenge({ expiresAt: new Date(Date.now() - 1_000).toISOString() }),
    )
    const { username, password, submit } = renderLogin()

    await user.type(username, 'alice')
    await user.type(password, 'alice-pass-123')
    await user.click(submit())

    expect(await screen.findByText('This code has expired. Start again to get a new one.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verify code' })).toBeDisabled()
  })

  it('shows the notice handed over by the register or reset page', () => {
    renderLogin({ notice: 'Your account was created. Please sign in.' })
    expect(screen.getByRole('status')).toHaveTextContent('Your account was created. Please sign in.')
  })

  it('lets the password be revealed', async () => {
    const user = userEvent.setup()
    const { password } = renderLogin()

    await user.click(screen.getByRole('button', { name: 'Show password' }))
    expect(password.type).toBe('text')
  })

  it('sends a signed-in user straight on', () => {
    auth.isAuthenticated = true
    renderLoginWithoutQueries()
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
  })
})

function renderLoginWithoutQueries() {
  render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<p>Dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  )
}
