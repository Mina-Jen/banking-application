import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccountActionSheet, type AccountAction } from '../components/AccountActionSheet'
import { Alert } from '../components/Alert'
import { Button } from '../components/Button'
import {
  AccountRow,
  INFLOW,
  MaskedNumber,
  MonthBars,
  SplitMoney,
  greeting,
  monthTotals,
} from '../components/DashboardParts'
import { EmptyState } from '../components/EmptyState'
import { IconCard, IconDeposit, IconRefresh, IconTransfer, IconWithdraw } from '../components/Icon'
import { OpenAccountForm } from '../components/OpenAccountForm'
import { Sheet } from '../components/Sheet'
import { Skeleton } from '../components/Skeleton'
import { Toast } from '../components/Toast'
import { buttonClasses, cx, focusRing, focusRingOnDark, railAction } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { bankingApi, type Account } from '../api/banking'
import type { Transaction } from '../api/types'
import { errorMessage } from '../api/errors'
import { formatPesos, totalAmounts } from '../lib/money'

/** The backend rejects list sizes above 100. */
const LIST_PAGE_SIZE = 100

/** How many recent transactions to read per account for the lines and the month. */
const HISTORY_SIZE = 50

/** Accounts whose history the dashboard reads; past this the ledger still lists them all. */
const HISTORY_ACCOUNTS = 8

type ToastState = { tone: 'success' | 'error'; message: string }

type Histories = Record<string, Transaction[]>

function timeOf(date: Date) {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function activityTitle(transaction: Transaction) {
  switch (transaction.type) {
    case 'DEPOSIT':
      return 'Cash deposit'
    case 'WITHDRAW':
      return 'Cash withdrawal'
    case 'TRANSFER_IN':
      return transaction.referenceAccount ? `From •••• ${transaction.referenceAccount.slice(-4)}` : 'Transfer in'
    case 'TRANSFER_OUT':
      return transaction.referenceAccount ? `To •••• ${transaction.referenceAccount.slice(-4)}` : 'Transfer out'
    default:
      return transaction.description || transaction.type
  }
}

export function DashboardPage() {
  const { username } = useAuth()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [totalElements, setTotalElements] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const [histories, setHistories] = useState<Histories | null>(null)
  const [historyFailed, setHistoryFailed] = useState(false)
  const [opening, setOpening] = useState(false)
  const [action, setAction] = useState<AccountAction | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  /** Guards against an older refresh replacing a newer response. */
  const requestSequence = useRef(0)

  const loadHistories = useCallback(async (list: Account[], sequence: number) => {
    setHistoryFailed(false)
    try {
      const pages = await Promise.all(
        list
          .slice(0, HISTORY_ACCOUNTS)
          .map((account) => bankingApi.transactionHistory(account.accountNumber, 0, HISTORY_SIZE)),
      )
      if (sequence !== requestSequence.current) return
      const next: Histories = {}
      list.slice(0, HISTORY_ACCOUNTS).forEach((account, index) => {
        next[account.accountNumber] = pages[index]?.transactions ?? []
      })
      setHistories(next)
    } catch {
      if (sequence !== requestSequence.current) return
      setHistories(null)
      setHistoryFailed(true)
    }
  }, [])

  const loadAccounts = useCallback(async () => {
    const sequence = ++requestSequence.current
    setLoading(true)
    setFailure(null)
    try {
      const page = await bankingApi.accounts(0, LIST_PAGE_SIZE)
      if (sequence !== requestSequence.current) {
        return
      }
      setAccounts(page.accounts)
      setTotalElements(page.totalElements)
      setTotalPages(page.totalPages)
      setUpdatedAt(new Date())
      void loadHistories(page.accounts, sequence)
    } catch (cause) {
      if (sequence !== requestSequence.current) {
        return
      }
      setFailure(errorMessage(cause))
    } finally {
      if (sequence === requestSequence.current) {
        setLoading(false)
      }
    }
  }, [loadHistories])

  useEffect(() => {
    void loadAccounts()
  }, [loadAccounts])

  const total = totalAmounts(accounts.map((account) => account.balance))
  const actionsDisabled = loading || accounts.length === 0
  const now = new Date()
  const monthLabel = now.toLocaleDateString(undefined, { month: 'short' })
  const allTransactions = histories ? Object.values(histories).flat() : []
  const totals = monthTotals(allTransactions, now)
  const recent = [...allTransactions]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 6)
  const nameOf = (accountNumber: string) =>
    accounts.find((account) => account.accountNumber === accountNumber)?.accountName ?? accountNumber

  function onCreated(account: Account) {
    setOpening(false)
    setToast({
      tone: 'success',
      message: `Account ${account.accountNumber} opened with ${formatPesos(account.balance)}.`,
    })
    void loadAccounts()
  }

  function onMoneyMoved(movedBy: AccountAction, transaction: Transaction) {
    const message =
      movedBy === 'transfer'
        ? `${formatPesos(transaction.amount)} sent to ${transaction.referenceAccount ?? 'the recipient'}. Reference ${transaction.reference}. New balance ${formatPesos(transaction.balanceAfter)}.`
        : `${formatPesos(transaction.amount)} recorded. Reference ${transaction.reference}. New balance ${formatPesos(transaction.balanceAfter)}.`
    setAction(null)
    setToast({ tone: 'success', message })
    void loadAccounts()
  }

  return (
    <div>
      {/* First light over Manila Bay. The layout's header sits on top of this
          band, so it starts under it; the scrim keeps white copy above AA on the
          brightest part of the sky. */}
      <section
        className="relative isolate -mt-[var(--header-h)] bg-depth-4 bg-cover pt-[var(--header-h)] text-on-dark"
        style={{ backgroundImage: 'url(/images/unang-sinag.jpg)', backgroundPosition: 'center 62%' }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,var(--color-photo-scrim)_0%,transparent_24%),linear-gradient(90deg,var(--color-photo-scrim)_0%,var(--color-photo-scrim-soft)_55%,transparent_80%)] max-md:bg-[linear-gradient(180deg,var(--color-photo-scrim)_0%,var(--color-photo-scrim)_100%)]"
        />
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-14 sm:px-6 sm:pb-20 sm:pt-20">
          <p className="text-lg text-on-dark-muted">
            {greeting(now)}
            {username ? `, ${username}` : ''}
          </p>
          <p className="mt-1 text-sm text-on-dark-muted">Total balance</p>
          {loading ? (
            <>
              <p className="mt-3 text-sm text-on-dark-muted">Loading accounts…</p>
              <Skeleton className="mt-2 h-14 w-64 bg-on-dark/20 sm:h-20 sm:w-96" />
            </>
          ) : (
            <h1 className="m-0 mt-1 whitespace-nowrap text-[clamp(2.5rem,1.4rem+5vw,4.5rem)] font-medium leading-none tracking-[-0.02em]">
              <SplitMoney amount={total} className="tabular-nums" />
            </h1>
          )}
          <p className="mt-4 text-sm text-on-dark-muted">
            {loading
              ? 'Bukas na abot-kamay.'
              : `Across ${accounts.length} account${accounts.length === 1 ? '' : 's'} · Bukas na abot-kamay.`}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={buttonClasses('sun', 'md', 'min-h-12 px-6 text-[0.9375rem]')}
              disabled={actionsDisabled}
              onClick={() => setAction('transfer')}
            >
              <IconTransfer className="h-4 w-4" />
              Transfer
            </button>
            <button
              type="button"
              className={railAction}
              disabled={actionsDisabled}
              onClick={() => setAction('deposit')}
            >
              <IconDeposit className="h-4 w-4" />
              Deposit
            </button>
            <button
              type="button"
              className={railAction}
              disabled={actionsDisabled}
              onClick={() => setAction('withdraw')}
            >
              <IconWithdraw className="h-4 w-4" />
              Withdraw
            </button>
            <button
              type="button"
              onClick={() => void loadAccounts()}
              disabled={loading}
              className={cx(
                'press inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-on-dark-muted hover:text-on-dark disabled:opacity-60',
                focusRingOnDark,
              )}
            >
              <IconRefresh className="h-4 w-4" />
              {updatedAt ? `Updated ${timeOf(updatedAt)}` : 'Refresh'}
            </button>
          </div>
          {!loading && accounts.length === 0 && failure === null ? (
            <p className="mt-3 text-xs text-on-dark-muted">Open an account to use money actions.</p>
          ) : null}
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-12 px-4 pt-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="accounts-heading" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 id="accounts-heading" className="m-0 text-xl font-semibold tracking-[-0.01em] text-text">
              Your accounts
            </h2>
            {!loading && accounts.length > 0 ? (
              <span className="rounded-sm bg-surface-muted px-1.5 text-xs font-semibold text-text-muted">
                {accounts.length}
              </span>
            ) : null}
            <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setOpening(true)}>
              <IconDeposit className="h-4 w-4" />
              Open an account
            </Button>
          </div>

          {loading ? (
            <div>
              <p className="mb-3 text-sm text-text-subtle">Loading account cards…</p>
              <div className="space-y-2">
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            </div>
          ) : failure !== null ? (
            <Alert tone="error" title="The account list could not be loaded">
              <p>{failure}</p>
              <Button variant="secondary" className="mt-3" onClick={() => void loadAccounts()}>
                Try again
              </Button>
            </Alert>
          ) : accounts.length === 0 ? (
            <div className="border-y border-line py-4">
              <EmptyState
                title="Ready for your first account?"
                description="No accounts yet. Open one to get started."
                icon={<IconCard className="h-6 w-6" />}
                action={<Button onClick={() => setOpening(true)}>Open your first account</Button>}
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line-strong text-left text-sm text-text-subtle">
                      <th className="py-2 pr-4 font-medium">Account</th>
                      <th className="py-2 pr-4 font-medium">Number</th>
                      <th className="hidden py-2 pr-4 font-medium md:table-cell">Recent balance</th>
                      <th className="py-2 text-right font-medium">Balance</th>
                      <th className="hidden py-2 sm:table-cell">
                        <span className="sr-only">Manage</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((account) => (
                      <AccountRow
                        key={account.accountNumber}
                        account={account}
                        history={histories?.[account.accountNumber]}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 ? (
                <p className="mt-3 text-xs text-text-subtle">
                  Showing the first {LIST_PAGE_SIZE} of {totalElements} accounts.
                </p>
              ) : null}
            </>
          )}
        </section>

        <aside aria-labelledby="month-heading">
          <h2 id="month-heading" className="m-0 text-base font-semibold text-text">
            {now.toLocaleDateString(undefined, { month: 'long' })} so far
          </h2>
          <p className="mt-1 text-sm text-text-muted">
            Money in and out, {monthLabel} 1 – {monthLabel} {now.getDate()}
          </p>
          {historyFailed ? (
            <p className="mt-4 text-sm text-text-muted">This month's movement could not be loaded.</p>
          ) : histories === null ? (
            <Skeleton className="mt-4 h-32" />
          ) : (
            <div className="mt-4">
              <MonthBars totals={totals} monthLabel={monthLabel} />
              <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-line pt-4">
                <div>
                  <dt className="text-xs text-text-subtle">In</dt>
                  <dd className="m-0 mt-1 text-lg font-semibold tabular-nums">
                    {formatPesos(totals.inflow.toFixed(2))}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-text-subtle">Out</dt>
                  <dd className="m-0 mt-1 text-lg font-semibold tabular-nums">
                    {formatPesos(totals.outflow.toFixed(2))}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-text-subtle">Net</dt>
                  <dd className="m-0 mt-1 text-lg font-semibold tabular-nums">
                    {formatPesos((totals.inflow - totals.outflow).toFixed(2))}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </aside>
      </div>

      {accounts.length > 0 ? (
        <div className="mx-auto grid max-w-6xl gap-12 px-4 pt-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="activity-heading" className="min-w-0">
            <h2 id="activity-heading" className="m-0 mb-3 text-xl font-semibold tracking-[-0.01em] text-text">
              Recent activity
            </h2>
            {historyFailed ? (
              <p className="text-sm text-text-muted">Recent activity could not be loaded.</p>
            ) : histories === null ? (
              <Skeleton className="h-40" />
            ) : recent.length === 0 ? (
              <p className="border-y border-line py-4 text-sm text-text-muted">
                No transactions yet. Deposits, withdrawals and transfers will show here.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line-strong text-left text-text-subtle">
                      <th className="py-2 pr-4 font-medium">Date</th>
                      <th className="py-2 pr-4 font-medium">Details</th>
                      <th className="hidden py-2 pr-4 font-medium md:table-cell">Account</th>
                      <th className="py-2 pr-4 text-right font-medium">Amount</th>
                      <th className="hidden py-2 text-right font-medium sm:table-cell">Balance after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((transaction) => {
                      const inflow = INFLOW.has(transaction.type)
                      return (
                        <tr key={`${transaction.accountNumber}-${transaction.id}`} className="border-b border-line">
                          <td className="whitespace-nowrap py-3 pr-4 text-text-muted">
                            {new Date(transaction.createdAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="py-3 pr-4 text-text">{activityTitle(transaction)}</td>
                          <td className="hidden py-3 pr-4 md:table-cell">
                            <Link
                              to={`/accounts/${encodeURIComponent(transaction.accountNumber)}`}
                              className={cx('rounded-sm text-text-muted hover:text-action-strong hover:underline', focusRing)}
                            >
                              {nameOf(transaction.accountNumber)}{' '}
                              <MaskedNumber accountNumber={transaction.accountNumber} />
                            </Link>
                          </td>
                          <td
                            className={cx(
                              'whitespace-nowrap py-3 pr-4 text-right tabular-nums',
                              inflow ? 'font-semibold text-text' : 'text-text-muted',
                            )}
                          >
                            {inflow ? '+' : '−'}
                            {formatPesos(transaction.amount)}
                          </td>
                          <td className="hidden whitespace-nowrap py-3 text-right tabular-nums text-text-muted sm:table-cell">
                            {formatPesos(transaction.balanceAfter)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <aside aria-labelledby="before-heading">
            <h2 id="before-heading" className="m-0 mb-3 text-xl font-semibold tracking-[-0.01em] text-text">
              Before you send
            </h2>
            <p className="text-sm leading-relaxed text-text-muted">
              Every transfer shows its amount, the receiving account and your balance after, and waits for
              you to confirm.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-text-muted">
              Account numbers stay masked on screen. Copy number hands over the full number without showing
              it.
            </p>
          </aside>
        </div>
      ) : null}

      {/* The same morning, lower in the frame: the sun's line on the water. */}
      <footer
        className="relative isolate mt-16 flex min-h-56 items-end bg-depth-4 text-on-dark"
        style={{
          backgroundImage: 'url(/images/unang-sinag.jpg)',
          backgroundSize: '180% auto',
          backgroundPosition: '78% 92%',
        }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,var(--color-photo-scrim)_0%,var(--color-photo-scrim-soft)_60%,transparent_100%)]"
        />
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
          <p className="text-2xl font-medium tracking-[-0.01em]">Bukas na abot-kamay.</p>
          <p className="mt-2 text-sm text-on-dark-muted">Sinag · Demo project. Not a licensed bank.</p>
        </div>
      </footer>

      <Sheet
        open={opening}
        variant="bottom"
        title="Open a new account"
        description="The bank assigns its number automatically."
        onDismiss={() => setOpening(false)}
      >
        <section aria-labelledby="open-account-heading">
          <span id="open-account-heading" className="sr-only">
            Open a new account
          </span>
          <OpenAccountForm
            feedback="external"
            onError={(message) => setToast({ tone: 'error', message })}
            onCreated={onCreated}
          />
        </section>
      </Sheet>

      <AccountActionSheet
        action={action}
        accounts={accounts}
        onDismiss={() => setAction(null)}
        onDone={onMoneyMoved}
        onError={(message) => setToast({ tone: 'error', message })}
      />

      <Toast
        open={toast !== null}
        tone={toast?.tone}
        message={toast?.message ?? ''}
        onDismiss={() => setToast(null)}
      />
    </div>
  )
}
