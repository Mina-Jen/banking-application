import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FLAGS_CHANGED, RULE_LABEL, flagTypeLabel } from '../lib/flags'
import { Alert } from '../components/Alert'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmptyState } from '../components/EmptyState'
import { IconAlert, IconCheck, IconInbox, IconRefresh } from '../components/Icon'
import { Skeleton } from '../components/Skeleton'
import { Toast } from '../components/Toast'
import { buttonClasses, cx, eyebrow, focusRing, money } from '../components/ui'
import { bankingApi, type AnomalyFlag, type AnomalyFlagPage, type AnomalyStatus } from '../api/banking'
import { errorMessage } from '../api/errors'
import { formatDateTime } from '../lib/dates'
import { formatPesos } from '../lib/money'

const PAGE_SIZE = 10

type Filter = 'ALL' | AnomalyStatus
type PendingDecision = { flag: AnomalyFlag; status: 'REVIEWED' | 'DISMISSED' }
type ToastState = { tone: 'success' | 'error'; message: string }

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'OPEN', label: 'Open' },
  { value: 'REVIEWED', label: 'Reviewed' },
  { value: 'DISMISSED', label: 'Dismissed' },
  { value: 'ALL', label: 'All' },
]


const STATUS_STYLE: Record<AnomalyStatus, string> = {
  // One hue: an open flag carries the sun, settled ones fall back to ink.
  OPEN: 'bg-action-soft text-action ring-action/25',
  REVIEWED: 'bg-transparent text-text ring-line-strong',
  DISMISSED: 'bg-transparent text-text-muted ring-line',
}

function StatusBadge({ status }: { status: AnomalyStatus }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-semibold ring-1',
        STATUS_STYLE[status],
      )}
    >
      {status === 'OPEN' ? (
        <IconAlert className="h-3.5 w-3.5" />
      ) : status === 'REVIEWED' ? (
        <IconCheck className="h-3.5 w-3.5" />
      ) : null}
      {status === 'OPEN' ? 'Open' : status === 'REVIEWED' ? 'Reviewed' : 'Dismissed'}
    </span>
  )
}

/**
 * The ADMIN work queue for rule findings: unusual amounts and bursts of
 * outbound transactions.
 *
 * A decision closes a flag for good, so both buttons ask for confirmation and
 * the dialog says so. Nothing here moves money; a flag is a note to a human, and
 * the transaction it describes has already been recorded.
 */
export function ReviewQueuePage() {
  const [filter, setFilter] = useState<Filter>('OPEN')
  const [page, setPage] = useState(0)
  const [result, setResult] = useState<AnomalyFlagPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingDecision | null>(null)
  const [deciding, setDeciding] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  /** A slow response for an old filter must not overwrite the new filter's list. */
  const sequence = useRef(0)

  const load = useCallback(async (status: Filter, targetPage: number) => {
    const current = ++sequence.current
    setLoading(true)
    setFailure(null)
    try {
      const pageResult = await bankingApi.anomalyFlags(
        status === 'ALL' ? undefined : status,
        targetPage,
        PAGE_SIZE,
      )
      if (current !== sequence.current) {
        return
      }
      setResult(pageResult)
      setPage(pageResult.page)
    } catch (cause) {
      if (current === sequence.current) {
        setFailure(errorMessage(cause))
        setResult(null)
      }
    } finally {
      if (current === sequence.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void load(filter, 0)
  }, [filter, load])

  async function decide() {
    if (pending === null) {
      return
    }
    setDeciding(true)
    try {
      await bankingApi.reviewAnomalyFlag(pending.flag.id, pending.status)
      setToast({
        tone: 'success',
        message:
          pending.status === 'REVIEWED'
            ? `Flag ${pending.flag.transactionReference} marked as reviewed.`
            : `Flag ${pending.flag.transactionReference} dismissed.`,
      })
      setPending(null)
      window.dispatchEvent(new Event(FLAGS_CHANGED))
      await load(filter, page)
    } catch (cause) {
      setToast({ tone: 'error', message: errorMessage(cause) })
      setPending(null)
    } finally {
      setDeciding(false)
    }
  }

  const flags = result?.flags ?? []
  const totalPages = result?.totalPages ?? 1
  const totalElements = result?.totalElements ?? 0

  return (
    <div className="space-y-6">
      <section className="border-b border-line pt-4 pb-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className={eyebrow}>Risk review</p>
            <h1 className="mt-1 text-[clamp(1.75rem,1.2rem+2vw,2.5rem)] leading-tight font-medium tracking-[-0.02em] text-text">
              Anomaly review
            </h1>
            <p className="mt-2 max-w-xl text-base text-text-muted">
              Transactions the rules flagged for a human decision. Closing a flag records who
              reviewed it and when.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void load(filter, page)}
            disabled={loading}
          >
            <IconRefresh className="h-4 w-4" />
            Refresh
          </Button>
        </div>

        <div className="mt-6 inline-flex gap-1 rounded-md bg-surface-muted p-1 ring-1 ring-line" role="group" aria-label="Filter flags">
          {FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
              className={cx(
                'press inline-flex min-h-9 items-center rounded-sm px-3 text-sm font-medium',
                focusRing,
                filter === option.value
                  ? 'bg-surface text-text shadow-elevate-1'
                  : 'text-text-muted hover:text-text',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="flags-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className={eyebrow}>{filter === 'OPEN' ? 'Waiting on you' : 'Flags'}</p>
            <h2 id="flags-heading" className="mt-1 text-xl font-semibold tracking-[-0.01em] text-text">
              {totalElements === 0
                ? 'No flags'
                : `${totalElements} flag${totalElements === 1 ? '' : 's'}`}
            </h2>
          </div>
          <p className="text-xs text-text-subtle">Newest first</p>
        </div>

        {loading && result === null ? (
          <div className="space-y-3" role="status">
            <span className="sr-only">Loading flags…</span>
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-28" />
            ))}
          </div>
        ) : failure !== null ? (
          <Alert tone="error" title="The review queue could not be loaded">
            <p>{failure}</p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => void load(filter, 0)}>
              Try again
            </Button>
          </Alert>
        ) : flags.length === 0 ? (
          <div className="border-y border-line">
            <EmptyState
              title={filter === 'OPEN' ? 'Nothing waiting for review' : 'No flags in this view'}
              description={
                filter === 'OPEN'
                  ? 'Every flagged transaction has a decision. New flags appear here as they are raised.'
                  : 'Try another status filter.'
              }
              icon={<IconInbox className="h-6 w-6" />}
            />
          </div>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {flags.map((flag) => (
              <li key={flag.id} className="py-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-text">
                        {RULE_LABEL[flag.rule] ?? flag.rule}
                      </span>
                      <StatusBadge status={flag.status} />
                    </div>
                    <p className="mt-3 text-sm text-text">
                      <Link
                        to={`/accounts/${encodeURIComponent(flag.accountNumber)}`}
                        className="inline-block py-1 font-semibold text-action hover:text-action-strong"
                      >
                        Account {flag.accountNumber}
                      </Link>{' '}
                      · {flagTypeLabel(flag.transactionType)} ·{' '}
                      <span className="text-xs tracking-[0.02em] text-text-subtle tabular-nums">
                        {flag.transactionReference}
                      </span>
                    </p>
                    <p className="mt-2 max-w-2xl text-sm text-text-muted">{flag.details}</p>
                    <p className="mt-2 text-xs text-text-subtle">
                      Flagged {formatDateTime(flag.createdAt)}
                      {flag.status !== 'OPEN' && flag.reviewedAt
                        ? ` · ${flag.status === 'REVIEWED' ? 'Reviewed' : 'Dismissed'} by ${flag.reviewedBy ?? 'an admin'} on ${formatDateTime(flag.reviewedAt)}`
                        : null}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-3">
                    <p className={cx('text-xl font-medium text-text', money)}>
                      {formatPesos(flag.amount)}
                    </p>
                    {flag.status === 'OPEN' ? (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setPending({ flag, status: 'DISMISSED' })}
                        >
                          Dismiss
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => setPending({ flag, status: 'REVIEWED' })}
                        >
                          Mark reviewed
                        </Button>
                      </div>
                    ) : (
                      <Link
                        to={`/accounts/${encodeURIComponent(flag.accountNumber)}`}
                        className={buttonClasses('ghost', 'sm')}
                      >
                        View account
                      </Link>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="secondary"
              size="sm"
              disabled={loading || page <= 0}
              onClick={() => void load(filter, page - 1)}
            >
              Previous
            </Button>
            <span className="text-sm text-text-muted tabular-nums" aria-live="polite">
              Page {page + 1} of {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading || page >= totalPages - 1}
              onClick={() => void load(filter, page + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        open={pending !== null}
        title={pending?.status === 'DISMISSED' ? 'Dismiss this flag?' : 'Mark this flag as reviewed?'}
        description={
          pending?.status === 'DISMISSED'
            ? 'Dismissing records that the transaction needs no further action.'
            : 'Reviewing records that someone has looked into the transaction.'
        }
        confirmLabel={pending?.status === 'DISMISSED' ? 'Dismiss flag' : 'Mark reviewed'}
        busyLabel={pending?.status === 'DISMISSED' ? 'Dismissing…' : 'Saving…'}
        busy={deciding}
        onConfirm={() => void decide()}
        onCancel={() => setPending(null)}
      >
        <p className="text-sm text-text-muted">
          This decision cannot be changed. The flag stays in the audit trail either way.
        </p>
      </ConfirmDialog>

      <Toast
        open={toast !== null}
        tone={toast?.tone}
        message={toast?.message ?? ''}
        onDismiss={() => setToast(null)}
      />
    </div>
  )
}
