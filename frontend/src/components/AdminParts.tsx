import type { Account, AnomalyFlag } from '../api/banking'
import { formatPesos } from '../lib/money'

const DAYS = 14

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

/**
 * Flags raised per day over the last two weeks, one column a day. A day whose
 * flags are still OPEN is drawn in the sun; a day already settled stays in ink,
 * so the amber columns are the days that still need someone.
 */
export function FlagsPerDay({ flags, now = new Date() }: { flags: AnomalyFlag[]; now?: Date }) {
  const days = Array.from({ length: DAYS }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1 - index))
    return { date, key: dayKey(date), count: 0, open: false }
  })
  const byKey = new Map(days.map((day) => [day.key, day]))
  for (const flag of flags) {
    const day = byKey.get(dayKey(new Date(flag.createdAt)))
    if (day) {
      day.count += 1
      day.open ||= flag.status === 'OPEN'
    }
  }
  const peak = Math.max(1, ...days.map((day) => day.count))
  const total = days.reduce((sum, day) => sum + day.count, 0)
  const first = days[0].date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })

  return (
    <figure className="m-0">
      <div
        role="img"
        aria-label={`${total} flag${total === 1 ? '' : 's'} raised in the last ${DAYS} days`}
        className="flex h-14 items-end gap-1"
      >
        {days.map((day) => (
          <span
            key={day.key}
            title={`${day.date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}: ${day.count}`}
            className={day.count === 0 ? 'h-px flex-1 bg-line' : day.open ? 'flex-1 rounded-t-sm bg-sun' : 'flex-1 rounded-t-sm bg-line-strong'}
            style={day.count === 0 ? undefined : { height: `${Math.max(14, (day.count / peak) * 100)}%` }}
          />
        ))}
      </div>
      <figcaption className="mt-2 flex justify-between text-xs text-text-subtle">
        <span>Flags per day · since {first}</span>
        <span>Today</span>
      </figcaption>
    </figure>
  )
}

/**
 * Each of the largest accounts as a share of everything on deposit, the rest
 * folded into one line. Shares are of the stored total, so they add up to the
 * bank, not to the accounts on screen.
 */
export function DepositShares({
  accounts,
  total: knownTotal,
  limit = 4,
}: {
  accounts: Account[]
  /** Everything on deposit, when known; otherwise the sum of `accounts`. */
  total?: number
  limit?: number
}) {
  const listed = accounts.reduce((sum, account) => sum + Number(account.balance), 0)
  const total = knownTotal !== undefined && knownTotal >= listed ? knownTotal : listed
  if (total <= 0) {
    return <p className="text-sm text-text-muted">No money on deposit yet.</p>
  }
  const sorted = [...accounts].sort((a, b) => Number(b.balance) - Number(a.balance))
  const top = sorted.slice(0, limit).map((account) => ({
    key: account.accountNumber,
    label: account.accountName,
    amount: Number(account.balance),
  }))
  const rest = total - top.reduce((sum, row) => sum + row.amount, 0)
  if (rest > 0.004) {
    top.push({ key: 'rest', label: 'All others', amount: rest })
  }

  return (
    <ul className="space-y-3 text-sm">
      {top.map((row) => {
        const share = (row.amount / total) * 100
        return (
          <li key={row.key} className="grid grid-cols-[minmax(0,8rem)_1fr_3rem] items-center gap-3">
            <span className="truncate text-text">{row.label}</span>
            <span className="h-2 rounded-sm bg-surface-muted" aria-hidden="true">
              <span className="block h-full rounded-sm bg-sun" style={{ width: `${Math.max(2, share)}%` }} />
            </span>
            <span className="text-right text-text-muted tabular-nums" aria-label={`${Math.round(share)}%, ${formatPesos(row.amount.toFixed(2))}`}>
              {Math.round(share)}%
            </span>
          </li>
        )
      })}
    </ul>
  )
}
