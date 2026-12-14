import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Alert } from '../components/Alert'
import { AuthLayout } from '../components/AuthLayout'
import { Button } from '../components/Button'
import { Input } from '../components/Input'
import { linkOnDark } from '../components/ui'
import { bankingApi } from '../api/banking'
import { errorMessage } from '../api/errors'
import { useAuth } from '../auth/AuthContext'
import { emailError, normalizeEmail } from '../lib/validation'

/**
 * Step one of a reset: the address.
 *
 * The backend answers 202 whether or not that address has an account, so this
 * page must too. It never says "no such account" — the only thing a visitor
 * learns here is that a code may arrive.
 */
export function ForgotPasswordPage() {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const problem = emailError(email)
  const shown = (submitted || touched) && problem !== null

  if (isAuthenticated) {
    return <Navigate to="/" replace />
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) {
      return
    }

    setSubmitted(true)
    if (problem !== null) {
      return
    }

    setError(null)
    setSubmitting(true)
    try {
      await bankingApi.forgotPassword(normalizeEmail(email))
      navigate('/reset-password', {
        replace: true,
        state: {
          email: normalizeEmail(email),
          notice: 'If that address has an account, a six-digit code is on its way.',
        },
      })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout
      eyebrow="Reset password"
      headline="BUKAS NA ABOT-KAMAY."
      subtitle="We will email a code that lets you choose a new password."
      footer={
        <>
          Remembered it?{' '}
          <Link to="/login" className={linkOnDark}>
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate aria-busy={submitting || undefined} className="space-y-5">
        {error ? <Alert tone="error">{error}</Alert> : null}

        <Input
          tone="onDark"
          label="Email"
          name="email"
          type="email"
          value={email}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          onChange={(event) => setEmail(event.target.value)}
          onBlur={() => setTouched(true)}
          invalid={shown}
          hint={shown ? problem : 'The address on the account.'}
        />

        <Button type="submit" variant="onDark" loading={submitting} className="w-full">
          {submitting ? 'Sending…' : 'Send reset code'}
        </Button>
      </form>
    </AuthLayout>
  )
}
