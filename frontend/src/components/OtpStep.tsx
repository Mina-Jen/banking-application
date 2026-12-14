import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Alert } from './Alert'
import { Button } from './Button'
import { OtpInput } from './OtpInput'
import { cx, hint, hintErrorOnDark, hintIdleOnDark, linkOnDark } from './ui'
import { ApiError, errorMessage } from '../api/errors'
import type { OtpChallenge, OtpResend } from '../api/types'
import { codeError } from '../lib/validation'

interface OtpStepProps {
  challenge: OtpChallenge
  /** Exchanges the code for a session. Resolves once the session is stored. */
  onVerify(code: string): Promise<void>
  /** Sends a replacement code. The previous code stops working. */
  onResend(): Promise<OtpResend>
  /** Clears the challenge and returns to the credentials form. */
  onStartOver(): void
  startOverLabel?: string
  heading?: string
}

/** Seconds left until `deadline`, refreshed once a second. */
function useCountdown(deadline: string | null | undefined): number {
  const target = useMemo(() => (deadline ? new Date(deadline).getTime() : 0), [deadline])
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!deadline) {
      return
    }
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [deadline])

  if (!target) {
    return 0
  }
  return Math.max(0, Math.ceil((target - now) / 1000))
}

function clockTime(iso: string | undefined): string {
  if (!iso) {
    return ''
  }
  const date = new Date(iso)
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/**
 * The second half of registration and every sign-in: the emailed code.
 *
 * The screen is shared so both flows cannot drift apart. It deliberately keeps
 * the code out of the URL and out of storage — the challenge id is the only
 * handle the backend accepts, and a new sign-in mails a new code.
 */
export function OtpStep({
  challenge,
  onVerify,
  onResend,
  onStartOver,
  startOverLabel = 'Use a different account',
  heading = 'Enter your code',
}: OtpStepProps) {
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // A resend mails a new code with new deadlines; keep the newest locally.
  const [expiresAt, setExpiresAt] = useState(challenge.expiresAt)
  const [resendAvailableAt, setResendAvailableAt] = useState(challenge.resendAvailableAt)

  const resendIn = useCountdown(resendAvailableAt)
  const expiresIn = useCountdown(expiresAt)
  const expired = expiresIn === 0
  const canResend = !expired && resendIn === 0 && !resending && !submitting

  const inlineCodeError = submitted ? codeError(code) : null

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || expired) {
      return
    }

    setSubmitted(true)
    if (codeError(code) !== null) {
      return
    }

    setError(null)
    setNotice(null)
    setSubmitting(true)
    try {
      await onVerify(code.trim())
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) {
        const wait = cause.retryAfterSeconds
        setError(wait ? `${cause.message} Try again in ${wait} seconds.` : cause.message)
      } else if (cause instanceof ApiError && cause.status === 403) {
        setError(cause.message)
      } else {
        setError(errorMessage(cause))
      }
      // The code must be retyped: it is either wrong or already spent.
      setCode('')
      setSubmitted(false)
    } finally {
      setSubmitting(false)
    }
  }

  async function onResendClick() {
    if (!canResend) {
      return
    }
    setError(null)
    setNotice(null)
    setResending(true)
    try {
      const resent = await onResend()
      setExpiresAt(resent.expiresAt)
      setResendAvailableAt(resent.resendAvailableAt)
      setCode('')
      setSubmitted(false)
      setNotice('A new code is on its way. The previous code no longer works.')
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) {
        const wait = cause.retryAfterSeconds
        setError(wait ? `${cause.message} Try again in ${wait} seconds.` : cause.message)
      } else {
        setError(errorMessage(cause))
      }
    } finally {
      setResending(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-busy={submitting || undefined} className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-on-dark">{heading}</h2>
        <p className="mt-1 text-sm text-on-dark-muted">
          We emailed a six-digit code to{' '}
          <span className="font-semibold text-on-dark">{challenge.maskedEmail}</span>.
        </p>
      </div>

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {expired && !error ? (
        <Alert tone="error">
          This code has expired. Start again to get a new one.
        </Alert>
      ) : null}

      <div>
        <OtpInput
          value={code}
          onChange={setCode}
          disabled={submitting || expired}
          invalid={inlineCodeError !== null}
          autoFocus
        />
        {inlineCodeError ? (
          <p role="alert" className={cx(hint, hintErrorOnDark, 'mt-1')}>
            {inlineCodeError}
          </p>
        ) : (
          <p className={cx(hint, hintIdleOnDark, 'mt-1')}>
            {expired
              ? 'The previous code cannot be used any more.'
              : `The code stops working at ${clockTime(expiresAt)}.`}
          </p>
        )}
      </div>

      <Button
        type="submit"
        variant="onDark"
        loading={submitting}
        disabled={expired}
        className="w-full"
      >
        {submitting ? 'Verifying…' : 'Verify code'}
      </Button>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <button
          type="button"
          onClick={onResendClick}
          disabled={!canResend}
          className={cx(
            'rounded-sm font-semibold text-on-dark underline decoration-on-dark/50 underline-offset-2',
            'hover:decoration-on-dark disabled:cursor-not-allowed disabled:text-on-dark-muted disabled:no-underline',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-dark',
          )}
        >
          {resending ? 'Sending a new code…' : canResend ? 'Resend code' : `Resend in ${resendIn}s`}
        </button>

        <button type="button" onClick={onStartOver} className={cx('rounded-sm', linkOnDark)}>
          {startOverLabel}
        </button>
      </div>
    </form>
  )
}
