import { useState, type FocusEvent, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Alert } from '../components/Alert'
import { AuthLayout } from '../components/AuthLayout'
import { Button } from '../components/Button'
import { Input } from '../components/Input'
import { OtpInput } from '../components/OtpInput'
import { PasswordInput } from '../components/PasswordInput'
import { cx, hint, hintErrorOnDark, hintIdleOnDark, linkOnDark } from '../components/ui'
import { bankingApi } from '../api/banking'
import { ApiError, errorMessage } from '../api/errors'
import { useAuth } from '../auth/AuthContext'
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  codeError,
  emailError,
  normalizeEmail,
  passwordError,
} from '../lib/validation'

interface LocationState {
  email?: string
  notice?: string
}

type Field = 'email' | 'password' | 'confirm-password'

const FIELDS: readonly Field[] = ['email', 'password', 'confirm-password']

/**
 * Step two of a reset: the emailed code and the new password.
 *
 * The address is repeated here because the backend matches the code against the
 * account that owns that address. It is prefilled from the previous step and
 * stays editable, so a direct visit or a refresh still works.
 */
export function ResetPasswordPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { isAuthenticated } = useAuth()
  const state = (location.state ?? {}) as LocationState

  const [email, setEmail] = useState(state.email ?? '')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [touched, setTouched] = useState<Record<Field, boolean>>({
    email: false,
    password: false,
    'confirm-password': false,
  })
  const [error, setError] = useState<string | null>(null)

  const problems: Record<Field, string | null> = {
    email: emailError(email),
    password: passwordError(password),
    'confirm-password':
      confirm === '' ? 'Repeat the password.' : confirm === password ? null : 'The two passwords differ.',
  }
  const shown = (field: Field) => (submitted || touched[field]) && problems[field] !== null
  const codeProblem = submitted ? codeError(code) : null

  if (isAuthenticated) {
    return <Navigate to="/" replace />
  }

  function onBlur(event: FocusEvent<HTMLInputElement>) {
    const field = event.target.name as Field
    if (event.target.value !== '') {
      setTouched((current) => ({ ...current, [field]: true }))
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) {
      return
    }

    setSubmitted(true)
    const firstInvalid = FIELDS.find((field) => problems[field] !== null)
    if (firstInvalid || codeError(code) !== null) {
      if (firstInvalid) {
        ;(event.currentTarget.elements.namedItem(firstInvalid) as HTMLInputElement | null)?.focus()
      }
      return
    }

    setError(null)
    setSubmitting(true)
    try {
      await bankingApi.resetPassword(normalizeEmail(email), code.trim(), password)
      navigate('/login', {
        replace: true,
        state: { notice: 'Your password was changed. Sign in with the new one.' },
      })
    } catch (cause) {
      // 400 is the SAME answer for a wrong, expired, used or unknown code;
      // 422 is the password policy or "must differ from the current one".
      setError(cause instanceof ApiError ? cause.message : errorMessage(cause))
      if (cause instanceof ApiError && cause.status === 400) {
        setCode('')
        setSubmitted(false)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout
      eyebrow="Choose a new password"
      headline="BUKAS NA ABOT-KAMAY."
      subtitle="Enter the code from the email and pick a password you have not used here before."
      footer={
        <>
          Changed your mind?{' '}
          <Link to="/login" className={linkOnDark}>
            Back to sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate aria-busy={submitting || undefined} className="space-y-5">
        {state.notice && !error ? <Alert tone="info">{state.notice}</Alert> : null}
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
          required
          onChange={(event) => setEmail(event.target.value)}
          onBlur={onBlur}
          invalid={shown('email')}
          hint={shown('email') ? problems.email : 'The address the code was sent to.'}
        />

        <div>
          <p className="text-sm font-semibold text-on-dark">Code</p>
          <div className="mt-1">
            <OtpInput
              value={code}
              onChange={setCode}
              disabled={submitting}
              invalid={codeProblem !== null}
              autoFocus={email !== ''}
              label="Six-digit reset code"
            />
          </div>
          {codeProblem ? (
            <p role="alert" className={cx(hint, hintErrorOnDark)}>
              {codeProblem}
            </p>
          ) : (
            <p className={cx(hint, hintIdleOnDark)}>
              Six digits, valid for ten minutes after the email was sent.
            </p>
          )}
        </div>

        <PasswordInput
          tone="onDark"
          label="New password"
          name="password"
          value={password}
          autoComplete="new-password"
          required
          onChange={(event) => setPassword(event.target.value)}
          onBlur={onBlur}
          invalid={shown('password')}
          hint={
            shown('password')
              ? problems.password
              : `${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters, and not the current one.`
          }
        />

        <PasswordInput
          tone="onDark"
          label="Repeat new password"
          name="confirm-password"
          value={confirm}
          autoComplete="new-password"
          required
          onChange={(event) => setConfirm(event.target.value)}
          onBlur={onBlur}
          invalid={shown('confirm-password')}
          hint={shown('confirm-password') ? problems['confirm-password'] : undefined}
        />

        <Button type="submit" variant="onDark" loading={submitting} className="w-full">
          {submitting ? 'Saving…' : 'Set new password'}
        </Button>
      </form>
    </AuthLayout>
  )
}
