/** Sent by a page that closed a flag, so the rail's open count catches up at once. */
export const FLAGS_CHANGED = 'sinag:flags-changed'

export const RULE_LABEL: Record<string, string> = {
  UNUSUAL_AMOUNT: 'Unusual amount',
  VELOCITY: 'Rapid movement',
}

/** The backend only flags money leaving an account: withdrawals and transfers out. */
export function flagTypeLabel(type: string): string {
  return type === 'WITHDRAW' ? 'Withdrawal' : 'Transfer out'
}
