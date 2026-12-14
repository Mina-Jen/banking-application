import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ResetPasswordPage } from './ResetPasswordPage'
import { bankingApi } from '../api/banking'
import { ApiError } from '../api/errors'

vi.mock('../api/banking', () => ({ bankingApi: { resetPassword: vi.fn() } }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false }) }))

const resetPassword = vi.mocked(bankingApi.resetPassword)

function LoginStandIn() {
  const notice = (useLocation().state as { notice?: string } | null)?.notice
  return <p>Login page: {notice}</p>
}

function renderReset(state?: { email?: string; notice?: string }) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/reset-password', state }]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/login" element={<LoginStandIn />} />
      </Routes>
    </MemoryRouter>,
  )
  return {
    email: screen.getByLabelText('Email'),
    code: screen.getByLabelText('Digit 1'),
    password: screen.getByLabelText('New password'),
    confirm: screen.getByLabelText('Repeat new password'),
    submit: () => screen.getByRole('button', { name: /^(Set new password|Saving…)$/ }),
  }
}

async function fillValid(
  user: ReturnType<typeof userEvent.setup>,
  fields: ReturnType<typeof renderReset>,
) {
  await user.type(fields.code, '123456')
  await user.type(fields.password, 'brand-new-pass-1')
  await user.type(fields.confirm, 'brand-new-pass-1')
  await user.click(fields.submit())
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    resetPassword.mockReset()
  })

  it('prefills the address carried over from the forgot step', () => {
    const notice = 'If that address has an account, a six-digit code is on its way.'
    const { email } = renderReset({ email: 'alice@example.test', notice })
    expect(email).toHaveValue('alice@example.test')
    expect(screen.getByText(notice)).toBeInTheDocument()
  })

  it('asks for the address when the page is opened directly', async () => {
    const user = userEvent.setup()
    const { email, submit } = renderReset()

    await user.click(submit())

    expect(email).toHaveAccessibleDescription('Enter your email address.')
    expect(resetPassword).not.toHaveBeenCalled()
  })

  it('rejects a short code and a short password without calling the backend', async () => {
    const user = userEvent.setup()
    const { code, password, submit } = renderReset({ email: 'alice@example.test' })

    await user.type(code, '12')
    await user.type(password, 'short')
    await user.click(submit())

    expect(resetPassword).not.toHaveBeenCalled()
    expect(screen.getByText('Enter the six-digit code from the email.')).toBeInTheDocument()
    expect(password).toHaveAccessibleDescription('Password must be at least 8 characters.')
  })

  it('resets the password and sends the user to sign in with a notice', async () => {
    const user = userEvent.setup()
    resetPassword.mockResolvedValue()
    const fields = renderReset({ email: 'alice@example.test' })

    await fillValid(user, fields)

    expect(resetPassword).toHaveBeenCalledWith(
      'alice@example.test',
      '123456',
      'brand-new-pass-1',
    )
    expect(
      await screen.findByText('Login page: Your password was changed. Sign in with the new one.'),
    ).toBeInTheDocument()
  })

  it('treats every wrong, expired or unknown code identically and clears the boxes', async () => {
    const user = userEvent.setup()
    resetPassword.mockRejectedValue(new ApiError(400, 'Bad Request', 'Invalid or expired code.'))
    const fields = renderReset({ email: 'alice@example.test' })

    await fillValid(user, fields)

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid or expired code.')
    expect(fields.code).toHaveValue('')
    expect(screen.queryByText(/Login page/)).not.toBeInTheDocument()
  })

  it('shows the password-policy refusal from the backend', async () => {
    const user = userEvent.setup()
    resetPassword.mockRejectedValue(
      new ApiError(422, 'Unprocessable Entity', 'New password must differ from the current one.'),
    )
    const fields = renderReset({ email: 'alice@example.test' })

    await fillValid(user, fields)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'New password must differ from the current one.',
    )
    // A policy refusal is not a bad code, so the digits stay in place.
    expect(fields.code).toHaveValue('1')
  })
})
