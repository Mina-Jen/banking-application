import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DepositShares, FlagsPerDay } from '../components/AdminParts'
import { FLAGS_CHANGED, RULE_LABEL, flagTypeLabel } from '../lib/flags'
import { Alert } from '../components/Alert'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { greeting } from '../components/DashboardParts'
import { EmptyState } from '../components/EmptyState'
import {
  IconAlert,
  IconCheck,
  IconChevronRight,
  IconInbox,
  IconRefresh,
} from '../components/Icon'
import { Input } from '../components/Input'
import { Skeleton } from '../components/Skeleton'
import { Toast } from '../components/Toast'
import { buttonClasses, cx, focusRing, link, money, tableCell, tableHead } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import {
  bankingApi,
  type Account,
  type AnomalyFlag,
  type AnomalyFlagPage,
  type ReconciliationReport,
} from '../api/banking'
import { errorMessage } from '../api/errors'
import { formatDateTime } from '../lib/dates'
import { formatPesos } from '../lib/money'
import { MAX_ACCOUNT_NUMBER_LENGTH, accountNumberError } from '../lib/validation'

const ACCOUNTS_PAGE_SIZE = 10
/** The open flags shown on the overview; the rest wait in the review queue. */
const FLAGS_ON_OVERVIEW = 5
/** The backend's page cap: the share bars and the flag chart read one full page. */
const WIDE_PAGE = 100

type FlagFilter = 'OPEN' | 'REVIEWED' | 'DISMISSED'
type PendingDecision = { flag: AnomalyFlag; status: 'REVIEWED' | 'DISMISSED' }
const FLAG_FILTERS: Array<{ value: FlagFilter; label: string }> = [
  { value: 'OPEN', label: 'Open' },
  { value: 'REVIEWED', label: 'Reviewed' },
  { value: 'DISMISSED', label: 'Dismissed' },
]

type ToastState = { tone: 'success' | 'error'; message: string }

/** One figure in the photo strip. `value` is null while the figure is loading. */
function Kpi({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-sm text-on-dark-muted">{label}</dt>
      <dd className="mt-1">
        {value === null ? (
          <Skeleton className="h-7 w-24 bg-on-dark/20" />
        ) : (
          <span className={cx('text-2xl leading-none font-medium text-on-dark', money)}>{value}</span>
        )}
      </dd>
    </div>
  )
}

/** The ledger verdict, set on the photo strip: quiet when it balances, loud when it does not. */
function LedgerStatus({ report }: { report: ReconciliationReport | null }) {
  if (report === null) {
    return null
  }
  const balanced = report.reconciled
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 text-sm font-semibold',
        balanced ? 'text-on-dark' : 'rounded-md bg-danger-soft px-2 py-0.5 text-danger-strong ring-1 ring-danger/20',
      )}
    >
      {balanced ? <IconCheck className="h-3.5 w-3.5" /> : <IconAlert className="h-3.5 w-3.5" />}
      {balanced ? 'Balanced' : 'Discrepancies found'}
    </span>
  )
}

/**
 * The ADMIN landing page.
 *
 * It is a read-only operations view on purpose: the bank's own staff can inspect
 * every account, run the ledger check and work the anomaly queue, but the money
 * forms live only on the account holder's side. The backend enforces the same
 * split with a 403, so hiding the controls here is presentation, not security.
 */
export function AdminDashboardPage() {
  const navigate = useNavigate()
  const { username } = useAuth()
  const lookupRef = useRef<HTMLInputElement>(null)

  const [flagFilter, setFlagFilter] = useState<FlagFilter>('OPEN')
  const [flagList, setFlagList] = useState<AnomalyFlagPage | null>(null)
  const [flagsLoading, setFlagsLoading] = useState(true)
  const [flagsFailure, setFlagsFailure] = useState<string | null>(null)
  const [recentFlags, setRecentFlags] = useState<AnomalyFlag[] | null>(null)
  const [allAccounts, setAllAccounts] = useState<Account[] | null>(null)
  const [pending, setPending] = useState<PendingDecision | null>(null)
  const [deciding, setDeciding] = useState(false)
  const flagsSequence = useRef(0)

  const [accounts, setAccounts] = useState<Account[]>([])
  const [page, setPage] = useState(0)
  const [totalElements, setTotalElements] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [accountsLoading, setAccountsLoading] = useState(true)
  const [accountsFailure, setAccountsFailure] = useState<string | null>(null)

  const [report, setReport] = useState<ReconciliationReport | null>(null)
  const [reportLoading, setReportLoading] = useState(true)
  const [reportFailure, setReportFailure] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  const [openFlags, setOpenFlags] = useState<number | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  const [lookup, setLookup] = useState('')
  const [lookupBusy, setLookupBusy] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)

  /** Guards against an older accounts response replacing a newer one. */
  const accountsSequence = useRef(0)

  const loadAccounts = useCallback(async (targetPage: number) => {
    const sequence = ++accountsSequence.current
    setAccountsLoading(true)
    setAccountsFailure(null)
    try {
      const result = await bankingApi.accounts(targetPage, ACCOUNTS_PAGE_SIZE)
      if (sequence !== accountsSequence.current) {
        return
      }
      setAccounts(result.accounts)
      setPage(result.page)
      setTotalElements(result.totalElements)
      setTotalPages(Math.max(1, result.totalPages))
    } catch (cause) {
      if (sequence === accountsSequence.current) {
        setAccountsFailure(errorMessage(cause))
      }
    } finally {
      if (sequence === accountsSequence.current) {
        setAccountsLoading(false)
      }
    }
  }, [])

  const loadReport = useCallback(async () => {
    setReportLoading(true)
    setReportFailure(null)
    try {
      setReport(await bankingApi.reconciliation())
    } catch (cause) {
      setReportFailure(errorMessage(cause))
    } finally {
      setReportLoading(false)
    }
  }, [])

  const loadOpenFlagCount = useCallback(async () => {
    try {
      const open: AnomalyFlagPage = await bankingApi.anomalyFlags('OPEN', 0, 1)
      setOpenFlags(open.totalElements)
    } catch {
      // The count is a convenience; the queue page reports its own errors.
      setOpenFlags(null)
    }
  }, [])

  const loadFlags = useCallback(async (status: FlagFilter) => {
    const sequence = ++flagsSequence.current
    setFlagsLoading(true)
    setFlagsFailure(null)
    try {
      const result = await bankingApi.anomalyFlags(status, 0, FLAGS_ON_OVERVIEW)
      if (sequence === flagsSequence.current) {
        setFlagList(result)
      }
    } catch (cause) {
      if (sequence === flagsSequence.current) {
        setFlagsFailure(errorMessage(cause))
        setFlagList(null)
      }
    } finally {
      if (sequence === flagsSequence.current) {
        setFlagsLoading(false)
      }
    }
  }, [])

  /** The chart and the share bars: one wide page each, and both optional. */
  const loadWide = useCallback(async () => {
    const [flags, everyAccount] = await Promise.allSettled([
      bankingApi.anomalyFlags(undefined, 0, WIDE_PAGE),
      bankingApi.accounts(0, WIDE_PAGE),
    ])
    setRecentFlags(flags.status === 'fulfilled' ? flags.value.flags : null)
    setAllAccounts(everyAccount.status === 'fulfilled' ? everyAccount.value.accounts : null)
  }, [])

  useEffect(() => {
    void loadAccounts(0)
    void loadReport()
    void loadOpenFlagCount()
    void loadWide()
  }, [loadAccounts, loadReport, loadOpenFlagCount, loadWide])

  useEffect(() => {
    void loadFlags(flagFilter)
  }, [flagFilter, loadFlags])

  // "/" jumps to the account lookup, unless the person is already typing.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      const typing = target?.closest('input, textarea, select, [contenteditable="true"]')
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        lookupRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function refreshAll() {
    void loadAccounts(page)
    void loadReport()
    void loadOpenFlagCount()
    void loadFlags(flagFilter)
    void loadWide()
  }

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
      void loadOpenFlagCount()
      void loadWide()
      await loadFlags(flagFilter)
    } catch (cause) {
      setToast({ tone: 'error', message: errorMessage(cause) })
      setPending(null)
    } finally {
      setDeciding(false)
    }
  }

  async function runCheck() {
    setChecking(true)
    try {
      const result = await bankingApi.reconciliation()
      setReport(result)
      setReportFailure(null)
      setToast({
        tone: 'success',
        message: result.reconciled
          ? `Ledger check finished: all ${result.checkedAccounts} accounts balance.`
          : `Ledger check finished: ${result.discrepancies.length} account${result.discrepancies.length === 1 ? '' : 's'} do not balance.`,
      })
    } catch (cause) {
      setToast({ tone: 'error', message: errorMessage(cause) })
    } finally {
      setChecking(false)
    }
  }

  async function onLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const accountNumber = lookup.trim()
    if (accountNumberError(accountNumber) !== null || lookupBusy) {
      return
    }

    setLookupBusy(true)
    setLookupError(null)
    try {
      await bankingApi.getAccount(accountNumber)
      navigate(`/accounts/${encodeURIComponent(accountNumber)}`)
    } catch (cause) {
      setLookupError(errorMessage(cause))
      setLookup('')
    } finally {
      setLookupBusy(false)
    }
  }

  const discrepancies = report?.discrepancies ?? []
  const accountsLoadingFirstTime = accountsLoading && accounts.length === 0
  const flags = flagList?.flags ?? []
  const flagTotal = flagList?.totalElements ?? 0
  const ledgerLine =
    reportFailure !== null
      ? 'The ledger check could not run.'
      : report === null
        ? 'Checking the ledger…'
        : `${report.checkedAccounts} account${report.checkedAccounts === 1 ? '' : 's'} checked ${formatDateTime(report.checkedAt)}`

  return (
    <div>
      {/* Bantay: a strip of capiz-window light carries who is on watch and
          whether the books balance. The scrim runs from the text side so the
          greeting and figures keep their contrast over the bright floor. */}
      <section
        aria-labelledby="overview-heading"
        className="relative isolate bg-depth-4 bg-cover text-on-dark"
        style={{ backgroundImage: 'url(/images/liwanag.jpg)', backgroundPosition: 'center 62%' }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,var(--color-photo-scrim)_0%,var(--color-photo-scrim)_35%,var(--color-photo-scrim-soft)_75%,transparent_100%)]"
        />
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-10 gap-y-6 px-4 pt-10 pb-8 sm:px-6 lg:px-10">
          <div className="min-w-0">
            <h1
              id="overview-heading"
              className="text-[clamp(1.75rem,1.2rem+2vw,2.25rem)] leading-tight font-medium tracking-[-0.02em]"
            >
              {greeting()}, {username}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-on-dark-muted">
              <span>Ledger</span>
              <LedgerStatus report={report} />
              <span aria-hidden="true">·</span>
              <span>{ledgerLine}</span>
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="onDarkOutline" size="sm" onClick={() => void runCheck()} loading={checking}>
                {checking ? 'Checking ledger…' : 'Re-run check'}
              </Button>
              <Button variant="onDarkOutline" size="sm" onClick={refreshAll} disabled={accountsLoading}>
                <IconRefresh className="h-4 w-4" />
                Refresh
              </Button>
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-x-8 gap-y-4">
            <Kpi label="Funds on deposit" value={reportLoading && report === null ? null : formatPesos(report?.storedTotal ?? '0.00')} />
            <Kpi label="Accounts monitored" value={accountsLoadingFirstTime ? null : String(totalElements)} />
            <Kpi label="Open alerts" value={openFlags === null ? null : String(openFlags)} />
          </dl>
        </div>
      </section>

      <div className="mx-auto max-w-6xl space-y-14 px-4 py-10 sm:px-6 lg:px-10">
        {reportFailure !== null ? (
          <Alert tone="error" title="The ledger check could not run">
            <p>{reportFailure}</p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => void loadReport()}>
              Try again
            </Button>
          </Alert>
        ) : report !== null && !report.reconciled ? (
          <section aria-labelledby="ledger-heading">
            <h2 id="ledger-heading" className="text-xl font-semibold tracking-[-0.01em] text-danger-strong">
              {discrepancies.length} account{discrepancies.length === 1 ? '' : 's'} do not match the ledger
            </h2>
            <p className="mt-1 text-sm text-text-muted">
              Ledger total {formatPesos(report.ledgerTotal)} against stored total {formatPesos(report.storedTotal)}.
            </p>
            <div className="mt-4 overflow-x-auto border-t border-line">
              <table className="w-full min-w-[34rem] border-collapse text-left">
                <caption className="sr-only">Accounts whose stored balance does not match the ledger</caption>
                <thead>
                  <tr className="border-b border-line">
                    <th scope="col" className={tableHead}>Account</th>
                    <th scope="col" className={tableHead}>Ledger</th>
                    <th scope="col" className={tableHead}>Stored</th>
                    <th scope="col" className={tableHead}>Difference</th>
                  </tr>
                </thead>
                <tbody>
                  {discrepancies.map((item) => (
                    <tr key={item.accountNumber} className="border-b border-line last:border-0">
                      <td className={tableCell}>
                        <Link
                          to={`/accounts/${encodeURIComponent(item.accountNumber)}`}
                          className="font-semibold text-action hover:text-action-strong"
                        >
                          {item.accountNumber}
                        </Link>
                        <span className="block text-xs text-text-subtle">{item.accountName}</span>
                      </td>
                      <td className={cx(tableCell, money)}>{formatPesos(item.ledgerBalance)}</td>
                      <td className={cx(tableCell, money)}>{formatPesos(item.storedBalance)}</td>
                      <td className={cx(tableCell, money, 'font-semibold text-danger-strong')}>
                        {formatPesos(item.difference)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {report.discrepanciesTruncated ? (
                <p className="mt-2 text-xs text-text-subtle">More accounts mismatched than are listed here.</p>
              ) : null}
            </div>
          </section>
        ) : null}

        <section aria-labelledby="flags-heading">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <h2 id="flags-heading" className="text-xl font-semibold tracking-[-0.01em] text-text">
              {flagFilter === 'OPEN'
                ? `Needs you · ${flagList === null ? '…' : `${flagTotal} open flag${flagTotal === 1 ? '' : 's'}`}`
                : flagFilter === 'REVIEWED'
                  ? 'Recently reviewed'
                  : 'Recently dismissed'}
            </h2>
            <div className="flex flex-wrap items-center gap-4">
              <div role="group" aria-label="Filter flags" className="inline-flex gap-1 rounded-md bg-surface-muted p-1 ring-1 ring-line">
                {FLAG_FILTERS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={flagFilter === option.value}
                    onClick={() => setFlagFilter(option.value)}
                    className={cx(
                      'press inline-flex min-h-9 items-center rounded-sm px-3 text-sm font-medium',
                      focusRing,
                      flagFilter === option.value ? 'bg-surface text-text shadow-elevate-1' : 'text-text-muted hover:text-text',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <Link to="/review" className={link}>
                Open the review queue
              </Link>
            </div>
          </div>

          <div className="mt-4 border-t border-line">
            {flagsLoading && flagList === null ? (
              <div role="status" className="divide-y divide-line">
                <span className="sr-only">Loading flags…</span>
                {[0, 1, 2].map((row) => (
                  <div key={row} className="flex items-center gap-4 py-5">
                    <Skeleton className="h-10 flex-1" />
                    <Skeleton className="h-10 w-56" />
                  </div>
                ))}
              </div>
            ) : flagsFailure !== null ? (
              <div className="py-6">
                <Alert tone="error" title="Flags could not be loaded">
                  <p>{flagsFailure}</p>
                  <Button variant="secondary" size="sm" className="mt-3" onClick={() => void loadFlags(flagFilter)}>
                    Try again
                  </Button>
                </Alert>
              </div>
            ) : flags.length === 0 ? (
              <p className="border-b border-line py-6 text-sm text-text-muted">
                {flagFilter === 'OPEN'
                  ? 'Nothing is waiting for a decision. New flags appear here as the rules raise them.'
                  : 'No flags in this view yet.'}
              </p>
            ) : (
              <ul className="divide-y divide-line border-b border-line">
                {flags.map((flag) => (
                  <li key={flag.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
                    <div className="min-w-0 flex-1 basis-80">
                      <p className="text-base text-text">
                        <span className="font-semibold">{RULE_LABEL[flag.rule] ?? flag.rule}</span>
                        {' · '}
                        <Link
                          to={`/accounts/${encodeURIComponent(flag.accountNumber)}`}
                          className="inline-block py-1 font-medium text-action hover:text-action-strong"
                        >
                          Account {flag.accountNumber}
                        </Link>
                        {' · '}
                        {flagTypeLabel(flag.transactionType)}
                      </p>
                      <p className="text-sm text-text-muted">
                        {flag.details} · <span className="tabular-nums">{flag.transactionReference}</span> ·{' '}
                        {formatDateTime(flag.createdAt)}
                      </p>
                    </div>
                    <p className={cx('text-xl font-medium text-text', money)}>{formatPesos(flag.amount)}</p>
                    {flag.status === 'OPEN' ? (
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setPending({ flag, status: 'DISMISSED' })}>
                          Dismiss
                        </Button>
                        <Button size="sm" onClick={() => setPending({ flag, status: 'REVIEWED' })}>
                          Mark reviewed
                        </Button>
                      </div>
                    ) : (
                      <p className="w-56 text-right text-sm text-text-muted">
                        {flag.status === 'REVIEWED' ? 'Reviewed' : 'Dismissed'}
                        {flag.reviewedBy ? ` by ${flag.reviewedBy}` : ''}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {flagTotal > flags.length ? (
              <p className="mt-3 text-sm text-text-muted">
                Showing the newest {flags.length} of {flagTotal}.{' '}
                <Link to="/review" className={link}>
                  See them all
                </Link>
              </p>
            ) : null}
          </div>
        </section>

        <div className="grid items-start gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="accounts-heading" className="min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 id="accounts-heading" className="text-xl font-semibold tracking-[-0.01em] text-text">
                  All accounts
                </h2>
                <p className="mt-1 text-sm text-text-muted">Balances are read live on every visit.</p>
              </div>
              <form onSubmit={onLookup} noValidate className="flex items-start gap-2">
                <div className="w-56">
                  <Input
                    inputRef={lookupRef}
                    label="Open an account by number"
                    name="lookup-account-number"
                    value={lookup}
                    placeholder="200001"
                    maxLength={MAX_ACCOUNT_NUMBER_LENGTH}
                    onChange={(event) => setLookup(event.target.value)}
                    invalid={lookupError !== null}
                    hint={lookupError ?? 'Press / to jump here.'}
                  />
                </div>
                <Button type="submit" className="mt-6" loading={lookupBusy} disabled={lookup.trim() === ''}>
                  {lookupBusy ? 'Checking…' : 'Open account'}
                </Button>
              </form>
            </div>

            <div className="mt-4 border-y border-line">
              {accountsLoadingFirstTime ? (
                <div className="space-y-4 py-6" role="status">
                  <span className="sr-only">Loading accounts…</span>
                  {[0, 1, 2].map((row) => (
                    <div key={row} className="flex items-center gap-3">
                      <Skeleton className="h-10 flex-1" />
                      <Skeleton className="h-6 w-24" />
                    </div>
                  ))}
                </div>
              ) : accountsFailure !== null ? (
                <div className="py-6">
                  <Alert tone="error" title="The account list could not be loaded">
                    <p>{accountsFailure}</p>
                    <Button variant="secondary" size="sm" className="mt-3" onClick={() => void loadAccounts(page)}>
                      Try again
                    </Button>
                  </Alert>
                </div>
              ) : accounts.length === 0 ? (
                <div className="py-6">
                  <EmptyState
                    title="No accounts in the system yet"
                    description="Accounts opened by customers appear here."
                    icon={<IconInbox className="h-6 w-6" />}
                  />
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {accounts.map((account) => (
                    <li key={account.accountNumber} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1 basis-44">
                        <p className={cx('text-sm font-semibold text-text', money)}>{account.accountNumber}</p>
                        <p className="truncate text-sm text-text-subtle">{account.accountName}</p>
                      </div>
                      <div className="ml-auto flex items-center gap-3">
                        <p className={cx('text-sm font-semibold text-text', money)}>{formatPesos(account.balance)}</p>
                        <Link
                          to={`/accounts/${encodeURIComponent(account.accountNumber)}`}
                          className={buttonClasses('secondary', 'sm')}
                        >
                          View
                          <IconChevronRight className="h-4 w-4" />
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {totalPages > 1 ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={accountsLoading || page <= 0}
                  onClick={() => void loadAccounts(page - 1)}
                >
                  Previous
                </Button>
                <span className="text-sm text-text-muted tabular-nums" aria-live="polite">
                  Page {page + 1} of {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={accountsLoading || page >= totalPages - 1}
                  onClick={() => void loadAccounts(page + 1)}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </section>

          <aside aria-labelledby="shares-heading" className="space-y-10">
            <div>
              <h2 id="shares-heading" className="text-xl font-semibold tracking-[-0.01em] text-text">
                Where the deposits sit
              </h2>
              <div className="mt-4">
                {allAccounts === null ? (
                  <p className="text-sm text-text-muted">Shares are not available right now.</p>
                ) : (
                  <DepositShares
                    accounts={allAccounts}
                    total={report !== null ? Number(report.storedTotal) : undefined}
                  />
                )}
              </div>
            </div>
            {recentFlags !== null ? <FlagsPerDay flags={recentFlags} /> : null}
          </aside>
        </div>
      </div>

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
