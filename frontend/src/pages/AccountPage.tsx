import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert } from '../components/Alert'
import { AmountActionForm } from '../components/AmountActionForm'
import { Button } from '../components/Button'
import { IconArrowLeft } from '../components/Icon'
import { Skeleton } from '../components/Skeleton'
import { SegmentedPanels } from '../components/SegmentedPanels'
import { TransactionTable } from '../components/TransactionTable'
import { TransferForm } from '../components/TransferForm'
import { SplitMoney, useCopyNumber } from '../components/DashboardParts'
import { accountNumber as accountNumberStyle, buttonClasses, cx, eyebrow, focusRing } from '../components/ui'
import { bankingApi, type Account, type TransactionPage } from '../api/banking'
import { errorMessage } from '../api/errors'
import { useAuth } from '../auth/AuthContext'

const PAGE_SIZE = 10

/**
 * One account: its balance, the three ways to move money out of or into it, and
 * its transaction history.
 *
 * Laid out like the dashboard below its photograph: on paper, the name and the
 * balance large at the top, the history as a ruled table, and the money forms
 * beside it from `lg` up so the balance, the ledger and the next action share
 * one screen. No panel is boxed; sections are divided by rules.
 *
 * An ADMIN sees the same page without the money forms: the backend refuses an
 * admin deposit, withdrawal or transfer, so offering the controls would only
 * produce a 403.
 *
 * `accountNumber` comes from the URL. React Router has already percent-decoded
 * it, so it is used as-is — decoding again would corrupt a number containing a
 * literal '%' or '+'.
 */
export function AccountPage() {
  const { accountNumber = '' } = useParams()
  const { isAdmin } = useAuth()
  const copyNumber = useCopyNumber(accountNumber)

  const [account, setAccount] = useState<Account | null>(null)
  const [history, setHistory] = useState<TransactionPage | null>(null)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState<string | null>(null)
  const [historyBusy, setHistoryBusy] = useState(false)

  const loadAccount = useCallback(async () => {
    try {
      setAccount(await bankingApi.getAccount(accountNumber))
      setFatal(null)
    } catch (cause) {
      // 404 means "not yours" and "does not exist" alike, on purpose. Either
      // way there is nothing here to manage, and the backend message is safe to
      // show because it never names the account number.
      setFatal(errorMessage(cause))
    }
  }, [accountNumber])

  useEffect(() => {
    let active = true
    setLoading(true)

    void (async () => {
      await loadAccount()
      try {
        const first = await bankingApi.transactionHistory(accountNumber, 0, PAGE_SIZE)
        if (!active) {
          return
        }
        setHistory(first)
        // History is oldest-first, so start on the most recent page.
        setPage(Math.max(0, first.totalPages - 1))
      } catch {
        // The balance above is still usable without history; leave it empty.
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    })()

    return () => {
      active = false
    }
  }, [loadAccount, accountNumber])

  // Fetches whenever the page number changes, but not on the first render —
  // the effect above already loaded the initial page.
  useEffect(() => {
    if (history === null || loading) {
      return
    }
    let active = true
    setHistoryBusy(true)
    void bankingApi
      .transactionHistory(accountNumber, page, PAGE_SIZE)
      .then((result) => {
        if (active) {
          setHistory(result)
        }
      })
      .catch(() => {
        if (active) {
          setHistory(null)
        }
      })
      .finally(() => {
        if (active) {
          setHistoryBusy(false)
        }
      })
    return () => {
      active = false
    }
    // `history` is intentionally not a dependency: reading it here is only a
    // "has the first load happened" test, and depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, accountNumber, loading])

  /**
   * After money moves: refresh the balance and jump to the newest page of the
   * history, so the transaction the user just made is the one they see.
   */
  const afterMoneyMoved = useCallback(async () => {
    await loadAccount()
    try {
      const first = await bankingApi.transactionHistory(accountNumber, 0, PAGE_SIZE)
      const lastPage = Math.max(0, first.totalPages - 1)
      setHistory(lastPage === 0 ? first : await bankingApi.transactionHistory(accountNumber, lastPage, PAGE_SIZE))
      setPage(lastPage)
    } catch {
      // Keep the old history rather than blanking the page.
    }
  }, [loadAccount, accountNumber])

  const backLabel = isAdmin ? 'Back to the overview' : 'Back to your accounts'
  const backLink = (
    <Link
      to="/"
      className={cx(
        'inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-text-muted hover:text-text',
        focusRing,
      )}
    >
      <IconArrowLeft className="h-4 w-4" />
      {backLabel}
    </Link>
  )

  const historyRows = (
    <div className="divide-y divide-line">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-4 py-4">
          <Skeleton className="h-5 flex-1" />
          <Skeleton className="h-5 w-24" />
        </div>
      ))}
    </div>
  )

  if (loading) {
    return (
      <div className="pt-2">
        {backLink}
        <header className="mt-6 flex flex-wrap items-end justify-between gap-8 border-b border-line pb-8">
          <div>
            <p className={eyebrow}>Loading account {accountNumber}…</p>
            <Skeleton className="mt-3 h-10 w-64" />
          </div>
          <Skeleton className="h-16 w-72" />
        </header>
        <section aria-label="Loading transaction history" className="mt-10 max-w-3xl">
          <Skeleton className="h-7 w-48" />
          <div className="mt-4">{historyRows}</div>
        </section>
      </div>
    )
  }

  if (fatal !== null || account === null) {
    return (
      <div className="space-y-4 pt-2">
        {backLink}
        <Alert tone="error" title="This account is not available">
          {fatal ?? 'The account could not be loaded.'}
        </Alert>
      </div>
    )
  }

  const totalPages = history?.totalPages ?? 0
  const currentPage = history?.page ?? page

  return (
    <div className="pt-2">
      {backLink}

      <header className="mt-6 flex flex-wrap items-end justify-between gap-x-12 gap-y-6 border-b border-line pb-8">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.75rem,1.2rem+2vw,2.5rem)] leading-tight font-medium tracking-[-0.02em] text-balance text-text">
            {account.accountName}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-muted">
            <span className={accountNumberStyle}>{account.accountNumber}</span>
            <button
              type="button"
              onClick={() => void copyNumber.copy()}
              className={cx('min-h-9 rounded-md px-1 font-semibold text-action hover:text-action-strong', focusRing)}
            >
              Copy number
            </button>
            <span aria-live="polite" className="text-text-subtle">
              {copyNumber.status === 'copied'
                ? 'Copied.'
                : copyNumber.status === 'unavailable'
                  ? 'Copying is not available here.'
                  : ''}
            </span>
          </div>
        </div>
        <div className="sm:text-right">
          <p className={eyebrow}>Balance</p>
          <p className="mt-1 text-[clamp(2.5rem,1.6rem+3.5vw,4rem)] leading-none font-medium whitespace-nowrap tabular-nums tracking-[0.01em] text-text">
            <SplitMoney amount={account.balance} />
          </p>
        </div>
      </header>

      <div className="mt-10 grid gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="history-heading" className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id="history-heading" className="text-xl font-semibold tracking-[-0.01em] text-text">
              Transaction history
            </h2>
            <p className="text-sm text-text-muted">
              {history
                ? `${history.totalElements} transaction${history.totalElements === 1 ? '' : 's'}, newest first`
                : 'History is unavailable right now.'}
            </p>
          </div>

          <div className="mt-4 border-t border-line">
            {historyBusy ? (
              <div role="status">
                <span className="sr-only">Loading transaction history…</span>
                {historyRows}
              </div>
            ) : history ? (
              <TransactionTable transactions={history.transactions} />
            ) : null}
          </div>

          {totalPages > 1 ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <Button
                variant="secondary"
                size="sm"
                disabled={historyBusy || currentPage <= 0}
                onClick={() => setPage(currentPage - 1)}
              >
                Older
              </Button>
              <span className="text-sm text-text-muted tabular-nums" aria-live="polite">
                Page {currentPage + 1} of {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={historyBusy || currentPage >= totalPages - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                Newer
              </Button>
            </div>
          ) : null}
        </section>

        {isAdmin ? (
          <aside aria-labelledby="admin-note-heading" className="border-t border-line pt-6 lg:border-t-0 lg:pt-0">
            <h2 id="admin-note-heading" className="text-xl font-semibold tracking-[-0.01em] text-text">
              Read-only view
            </h2>
            <p className="mt-2 text-sm text-text-muted">
              Administrators can see every account but cannot deposit, withdraw or transfer. Only
              the account holder moves money.
            </p>
            <Link to="/" className={cx(buttonClasses('secondary', 'sm'), 'mt-5')}>
              Back to the overview
            </Link>
          </aside>
        ) : (
          <aside
            aria-labelledby="move-money-heading"
            className="border-t border-line pt-6 lg:sticky lg:top-24 lg:self-start lg:border-t-0 lg:pt-0"
          >
            <h2 id="move-money-heading" className="text-xl font-semibold tracking-[-0.01em] text-text">
              Move money
            </h2>
            <p className="mt-1 text-sm text-text-muted">
              Every action asks you to confirm the amount before the money moves.
            </p>
            <div className="mt-5">
              <SegmentedPanels
                label="Money action"
                segments={[
                  {
                    id: 'deposit',
                    label: 'Deposit',
                    content: (
                      <AmountActionForm
                        kind="deposit"
                        accountNumber={account.accountNumber}
                        availableBalance={account.balance}
                        fieldLabel="Amount to deposit"
                        submitLabel="Deposit"
                        busyLabel="Depositing…"
                        run={(amount, key) => bankingApi.deposit(account.accountNumber, amount, key)}
                        onDone={() => void afterMoneyMoved()}
                      />
                    ),
                  },
                  {
                    id: 'withdraw',
                    label: 'Withdraw',
                    content: (
                      <AmountActionForm
                        kind="withdraw"
                        accountNumber={account.accountNumber}
                        availableBalance={account.balance}
                        fieldLabel="Amount to withdraw"
                        submitLabel="Withdraw"
                        busyLabel="Withdrawing…"
                        run={(amount, key) =>
                          bankingApi.withdraw(account.accountNumber, amount, key)
                        }
                        onDone={() => void afterMoneyMoved()}
                      />
                    ),
                  },
                  {
                    id: 'transfer',
                    label: 'Transfer',
                    content: (
                      <TransferForm
                        sourceAccountNumber={account.accountNumber}
                        availableBalance={account.balance}
                        run={(input, key) => bankingApi.transfer(input, key)}
                        onDone={() => void afterMoneyMoved()}
                      />
                    ),
                  },
                ]}
              />
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
