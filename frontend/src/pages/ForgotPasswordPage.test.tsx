import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ForgotPasswordPage } from './ForgotPasswordPage'
import { bankingApi } from '../api/banking'
import { ApiError } from '../api/errors'

vi.mock('../api/banking', () => ({ bankingApi: { forgotPassword: vi.fn() } }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false }) }))

const forgotPassword = vi.mocked(bankingApi.forgotPassword)

function ResetStandIn() {
  const state = (useLocation().state ?? {}) as { email?: string; notice?: string }
  return <p>Reset page: {state.email} — {state.notice}</p>
}

function renderForgot() {
  render(
    <MemoryRouter initialEntries={['/forgot-password']}>
      <Routes>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetStandIn />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return {
    email: screen.getByLabelText('Email'),
    submit: () => screen.getByRole('button', { name: /^Send(ing)? reset code$/ }),
  }
}

describe('ForgotPasswordPage', () => {
  beforeEach(() => {
    forgotPassword.mockReset()
  })

  it('asks only for the account email', () => {
    renderForgot()
    expect(screen.getByRole('heading', { name: 'BUKAS NA ABOT-KAMAY.' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  })

  it('rejects a malformed address without calling the backend', async () => {
    const user = userEvent.setup()
    const { email, submit } = renderForgot()

    await user.type(email, 'not-an-address')
    await user.click(submit())

    expect(forgotPassword).not.toHaveBeenCalled()
    expect(email).toHaveAccessibleDescription('Enter a valid email address.')
  })

  it('sends the normalised address and moves on to the code form', async () => {
    const user = userEvent.setup()
    forgotPassword.mockResolvedValue()
    const { email, submit } = renderForgot()

    await user.type(email, '  Alice@Example.Test ')
    await user.click(submit())

    expect(forgotPassword).toHaveBeenCalledWith('alice@example.test')
    expect(
      await screen.findByText(/Reset page: alice@example\.test .* If that address has an account/),
    ).toBeInTheDocument()
  })

  it('never says whether the address exists', async () => {
    const user = userEvent.setup()
    forgotPassword.mockResolvedValue()
    const { email, submit } = renderForgot()

    await user.type(email, 'nobody@example.test')
    await user.click(submit())

    expect(await screen.findByText(/If that address has an account/)).toBeInTheDocument()
    expect(screen.queryByText(/no account/i)).not.toBeInTheDocument()
  })

  it('reports an unreachable backend', async () => {
    const user = userEvent.setup()
    forgotPassword.mockRejectedValue(new ApiError(500, 'Internal Server Error', 'Mail is down.'))
    const { email, submit } = renderForgot()

    await user.type(email, 'alice@example.test')
    await user.click(submit())

    expect(await screen.findByRole('alert')).toHaveTextContent('Mail is down.')
    expect(screen.queryByText(/Reset page/)).not.toBeInTheDocument()
  })
})
