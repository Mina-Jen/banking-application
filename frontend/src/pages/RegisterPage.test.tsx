import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RegisterPage } from './RegisterPage'
import { ApiError } from '../api/errors'
import type { OtpChallenge } from '../api/types'

const auth = vi.hoisted(() => ({
  isAuthenticated: false,
  signUp: vi.fn<(username: string, email: string, password: string) => Promise<OtpChallenge>>(),
  verifyCode: vi.fn<(challengeId: string, code: string) => Promise<void>>(),
  resendCode: vi.fn<(challengeId: string) => Promise<{ expiresAt: string; resendAvailableAt: string }>>(),
}))

vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))

function challenge(): OtpChallenge {
  return {
    challengeId: 'verify-1',
    maskedEmail: 'n***r@example.test',
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 30_000).toISOString(),
  }
}

function LoginStandIn() {
  const notice = (useLocation().state as { notice?: string } | null)?.notice
  return <p>Login page: {notice}</p>
}

function renderRegister() {
  render(
    <MemoryRouter initialEntries={['/register']}>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/" element={<p>Dashboard</p>} />
        <Route path="/login" element={<LoginStandIn />} />
      </Routes>
    </MemoryRouter>,
  )
  return {
    username: screen.getByLabelText('Username'),
    email: screen.getByLabelText('Email'),
    password: screen.getByLabelText('Password'),
    confirm: screen.getByLabelText('Repeat password'),
    submit: () => screen.getByRole('button', { name: /^(Register|Creating…)$/ }),
  }
}

async function fillValid(
  user: ReturnType<typeof userEvent.setup>,
  fields: ReturnType<typeof renderRegister>,
) {
  await user.type(fields.username, ' New.User ')
  await user.type(fields.email, ' New.User@Example.Test ')
  await user.type(fields.password, 'long-enough-1')
  await user.type(fields.confirm, 'long-enough-1')
  await user.click(fields.submit())
}

describe('RegisterPage', () => {
  beforeEach(() => {
    auth.isAuthenticated = false
    auth.signUp.mockReset()
    auth.verifyCode.mockReset()
    auth.resendCode.mockReset()
  })

  it('keeps the names the browser tests rely on', () => {
    renderRegister()
    expect(screen.getByRole('heading', { name: 'BUKAS NA ABOT-KAMAY.' })).toBeInTheDocument()
    // Playwright matches the button name as a substring: only one may contain "Register".
    expect(screen.getAllByRole('button', { name: /register/i })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
    expect(screen.getByText('Demo project. Not a licensed bank.')).toBeInTheDocument()
    expect(screen.getAllByLabelText('Password')).toHaveLength(1)
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
  })

  it('shows the format guidance before anything is typed', () => {
    const { username, email, password } = renderRegister()
    expect(username).toHaveAccessibleDescription(
      '3 to 50 characters: lowercase letters, digits, dot, underscore or hyphen.',
    )
    expect(email).toHaveAccessibleDescription(
      'Every sign-in code is sent here, so use an inbox you can open now.',
    )
    expect(password).toHaveAccessibleDescription('8 to 72 characters.')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('flags a field once the user types in it and moves on', async () => {
    const user = userEvent.setup()
    const { username, email } = renderRegister()

    await user.type(username, 'ab')
    expect(username).not.toHaveAttribute('aria-invalid')

    await user.click(email)
    expect(username).toHaveAttribute('aria-invalid', 'true')
    expect(username).toHaveAccessibleDescription('Username must be at least 3 characters.')
  })

  it('rejects a malformed email once the field is left', async () => {
    const user = userEvent.setup()
    const { email, password } = renderRegister()

    await user.type(email, 'not-an-address')
    await user.click(password)

    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveAccessibleDescription('Enter a valid email address.')
  })

  it('re-checks a flagged field on every keystroke, so a fix clears it at once', async () => {
    const user = userEvent.setup()
    const { username, email } = renderRegister()

    await user.type(username, 'ab')
    await user.click(email)
    await user.type(username, 'c')

    expect(username).not.toHaveAttribute('aria-invalid')
    expect(username).toHaveAccessibleDescription(
      '3 to 50 characters: lowercase letters, digits, dot, underscore or hyphen.',
    )
  })

  it('does not judge a field the user has only passed through', async () => {
    const user = userEvent.setup()
    renderRegister()

    for (let i = 0; i < 4; i++) {
      await user.tab()
    }
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('flags mismatched passwords after leaving the repeat field', async () => {
    const user = userEvent.setup()
    const { password, confirm, username } = renderRegister()

    await user.type(password, 'long-enough-1')
    await user.type(confirm, 'long-enough-2')
    await user.click(username)

    expect(confirm).toHaveAccessibleDescription('The two passwords differ.')
  })

  it('on an invalid submit flags every field, focuses the first, and sends nothing', async () => {
    const user = userEvent.setup()
    const { username, password, confirm, submit } = renderRegister()

    await user.type(password, 'long-enough-1')
    await user.click(submit())

    expect(auth.signUp).not.toHaveBeenCalled()
    expect(username).toHaveAccessibleDescription('Choose a username.')
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Enter your email address.')
    expect(confirm).toHaveAccessibleDescription('Repeat the password.')
    expect(password).not.toHaveAttribute('aria-invalid')
    expect(username).toHaveFocus()
  })

  it('registers with the normalised username and email, then asks for the code', async () => {
    const user = userEvent.setup()
    auth.signUp.mockResolvedValue(challenge())
    const fields = renderRegister()

    await fillValid(user, fields)

    expect(auth.signUp).toHaveBeenCalledWith('new.user', 'new.user@example.test', 'long-enough-1')
    expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeInTheDocument()
    expect(screen.getByText('n***r@example.test')).toBeInTheDocument()
    // No session exists until the code is verified.
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument()
  })

  it('verifies the emailed code and lands on the dashboard', async () => {
    const user = userEvent.setup()
    auth.signUp.mockResolvedValue(challenge())
    auth.verifyCode.mockResolvedValue()
    const fields = renderRegister()

    await fillValid(user, fields)
    await screen.findByRole('heading', { name: 'Confirm your email' })

    await user.type(screen.getByLabelText('Digit 1'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify code' }))

    expect(auth.verifyCode).toHaveBeenCalledWith('verify-1', '123456')
    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
  })

  it('shows a busy "Creating…" button while the request runs', async () => {
    const user = userEvent.setup()
    auth.signUp.mockReturnValue(new Promise(() => {}))
    const fields = renderRegister()

    await fillValid(user, fields)

    const busy = screen.getByRole('button', { name: 'Creating…' })
    expect(busy).toBeDisabled()
    expect(busy).toHaveAttribute('aria-busy', 'true')
  })

  it('hands a created account over to the login page on "Go to sign in"', async () => {
    const user = userEvent.setup()
    auth.signUp.mockResolvedValue(challenge())
    const fields = renderRegister()

    await fillValid(user, fields)
    await screen.findByRole('heading', { name: 'Confirm your email' })
    await user.click(screen.getByRole('button', { name: 'Go to sign in' }))

    expect(
      await screen.findByText(
        'Login page: Your account was created. Sign in with your password to get a new code.',
      ),
    ).toBeInTheDocument()
  })

  it('shows the backend message when the username or email is taken', async () => {
    const user = userEvent.setup()
    auth.signUp.mockRejectedValue(
      new ApiError(409, 'Conflict', 'That username or email is already registered.'),
    )
    const fields = renderRegister()

    await fillValid(user, fields)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That username or email is already registered.',
    )
  })

  it('lets each password field be revealed on its own', async () => {
    const user = userEvent.setup()
    const { password, confirm } = renderRegister()
    const [showPassword] = screen.getAllByRole('button', { name: 'Show password' })

    await user.click(showPassword)
    expect(password).toHaveAttribute('type', 'text')
    expect(confirm).toHaveAttribute('type', 'password')
  })
})
