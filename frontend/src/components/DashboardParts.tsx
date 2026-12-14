import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Account } from '../api/banking'
import type { Transaction } from '../api/types'
import { formatPesos } from '../lib/money'
import { IconCheck, IconCopy } from './Icon'
import { cx, focusRing } from './ui'

/** Deposits and money arriving from another account. Everything else leaves. */
export const INFLOW = new Set(['DEPOSIT', 'TRANSFER_IN'])

/** "Magandang umaga / hapon / gabi": the greeting follows the viewer's clock. */
export function greeting(now = new Date()): string {
  const hour = now.getHours()
  if (hour < 12) return 'Magandang umaga'
  if (hour < 18) return 'Magandang hapon'
  return 'Magandang gabi'
}

/**
 * A balance split so the centavos sit raised and smaller: the eye reads the
 * pesos first. The full figure stays one string for assistive technology.
 */
export function SplitMoney({ amount, className }: { amount: string; className?: string }) {
  const formatted = formatPesos(amount)
  const dot = formatted.lastIndexOf('.')
  if (dot < 0) {
    return <span className={className}>{formatted}</span>
  }
  return (
    <span className={className} aria-label={formatted}>
      <span aria-hidden="true">{formatted.slice(0, dot)}</span>
      <span aria-hidden="true" className="ml-1 align-[0.7em] text-[0.5em]">
        {formatted.slice(dot)}
      </span>
    </span>
  )
}

/** Last four digits, with the masked groups dimmed so the readable ones lead. */
export function MaskedNumber({ accountNumber, revealed }: { accountNumber: string; revealed?: boolean }) {
  if (revealed) {
    return <span className="tabular-nums">{accountNumber}</span>
  }
  return (
    <span className="tabular-nums">
      <span className="text-text-subtle">•••• </span>
      {accountNumber.slice(-4)}
    </span>
  )
}

/**
 * Copy hands the full number over without ever showing it. When the browser
 * refuses the clipboard (an insecure origin, a denied permission), the number is
 * revealed instead, because a silent failure looks like a broken button.
 */
export function useCopyNumber(accountNumber: string) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'unavailable'>('idle')

  useEffect(() => {
    if (status === 'idle') {
      return
    }
    const timer = setTimeout(() => setStatus('idle'), 2400)
    return () => clearTimeout(timer)
  }, [status])

  async function copy() {
    if (!navigator.clipboard) {
      setStatus('unavailable')
      return
    }
    try {
      await navigator.clipboard.writeText(accountNumber)
      setStatus('copied')
    } catch {
      setStatus('unavailable')
    }
  }

  return { status, copy }
}

/**
 * A balance line drawn from the balance each transaction left behind, oldest to
 * newest. Two points are the least that makes a line; with fewer there is no
 * history to draw, and the cell says so in words.
 */
export function Sparkline({ history }: { history: Transaction[] | undefined }) {
  if (history === undefined) {
    return <span className="text-xs text-text-subtle">—</span>
  }
  const points = [...history]
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((transaction) => Number(transaction.balanceAfter))
    .filter((value) => Number.isFinite(value))
  if (points.length < 2) {
    return <span className="text-xs text-text-subtle">No movement yet</span>
  }
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const width = 96
  const height = 28
  const path = points
    .map((value, index) => {
      const x = (index / (points.length - 1)) * width
      const y = height - 3 - ((value - min) / span) * (height - 6)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-7 w-24" aria-hidden="true">
      <path d={path} fill="none" stroke="var(--color-sun)" strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  )
}

/** One ruled row of the accounts ledger. */
export function AccountRow({ account, history }: { account: Account; history: Transaction[] | undefined }) {
  const { status, copy } = useCopyNumber(account.accountNumber)
  const to = `/accounts/${encodeURIComponent(account.accountNumber)}`

  return (
    <tr data-account-number={account.accountNumber} className="border-b border-line">
      <td className="py-3 pr-4">
        <Link
          to={to}
          className={cx('rounded-sm font-semibold text-text hover:text-action-strong hover:underline', focusRing)}
        >
          {account.accountName}
        </Link>
      </td>
      <td className="py-3 pr-4 text-sm text-text-muted">
        <span className="inline-flex items-center gap-1 whitespace-nowrap sm:gap-2">
          <MaskedNumber accountNumber={account.accountNumber} revealed={status === 'unavailable'} />
          <button
            type="button"
            onClick={() => void copy()}
            className={cx(
              'press inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-text-muted hover:bg-surface-muted hover:text-text',
              focusRing,
            )}
          >
            {status === 'copied' ? <IconCheck className="h-4 w-4" /> : <IconCopy className="h-4 w-4" />}
            <span className="max-sm:sr-only">
              {status === 'copied' ? 'Copied' : status === 'unavailable' ? 'Number shown' : 'Copy number'}
            </span>
          </button>
          <span aria-live="polite" className="sr-only">
            {status === 'copied'
              ? 'Account number copied.'
              : status === 'unavailable'
                ? 'Copying is unavailable, so the full number is shown instead.'
                : ''}
          </span>
        </span>
      </td>
      <td className="hidden py-3 pr-4 md:table-cell">
        <Sparkline history={history} />
      </td>
      <td className="py-3 text-right font-semibold tabular-nums text-text">{formatPesos(account.balance)}</td>
      <td className="hidden py-3 pl-4 text-right sm:table-cell">
        <Link
          to={to}
          className={cx('rounded-sm text-sm font-semibold text-action hover:underline', focusRing)}
          aria-label={`Manage ${account.accountName}`}
        >
          Manage
        </Link>
      </td>
    </tr>
  )
}

export interface MonthTotals {
  days: { day: number; inflow: number; outflow: number }[]
  inflow: number
  outflow: number
}

/**
 * Money in and out for each day of the current month so far, across every
 * account. Transfers between the customer's own accounts count on both sides,
 * as they do on a statement.
 */
export function monthTotals(transactions: Transaction[], now = new Date()): MonthTotals {
  const today = now.getDate()
  const days = Array.from({ length: today }, (_, index) => ({ day: index + 1, inflow: 0, outflow: 0 }))
  let inflow = 0
  let outflow = 0
  for (const transaction of transactions) {
    const when = new Date(transaction.createdAt)
    if (when.getFullYear() !== now.getFullYear() || when.getMonth() !== now.getMonth()) continue
    const amount = Number(transaction.amount)
    if (!Number.isFinite(amount)) continue
    const slot = days[when.getDate() - 1]
    if (!slot) continue
    if (INFLOW.has(transaction.type)) {
      slot.inflow += amount
      inflow += amount
    } else {
      slot.outflow += amount
      outflow += amount
    }
  }
  return { days, inflow, outflow }
}

/** Paired daily bars: amber for money in, a quiet stone for money out. */
export function MonthBars({ totals, monthLabel }: { totals: MonthTotals; monthLabel: string }) {
  const peak = Math.max(1, ...totals.days.flatMap((day) => [day.inflow, day.outflow]))
  const last = totals.days.length
  const middle = Math.ceil(last / 2)
  return (
    <figure className="m-0">
      <div
        className="flex h-32 items-end gap-px border-b border-line-strong"
        role="img"
        aria-label={`Money in ${formatPesos(totals.inflow.toFixed(2))}, money out ${formatPesos(totals.outflow.toFixed(2))} this month`}
      >
        {totals.days.map((day) => (
          <div key={day.day} className="flex h-full flex-1 items-end gap-px">
            <span
              className="flex-1 rounded-t-sm bg-sun"
              style={{ height: `${(day.inflow / peak) * 100}%` }}
            />
            <span
              className="flex-1 rounded-t-sm bg-line-strong"
              style={{ height: `${(day.outflow / peak) * 100}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-text-subtle">
        <span>{monthLabel} 1</span>
        {last > 2 ? <span>{`${monthLabel} ${middle}`}</span> : null}
        <span>{`${monthLabel} ${last}`}</span>
      </div>
      <figcaption className="mt-3 flex gap-4 text-xs text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-sun" />
          Money in
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-line-strong" />
          Money out
        </span>
      </figcaption>
    </figure>
  )
}
