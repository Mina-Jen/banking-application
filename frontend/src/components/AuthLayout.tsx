import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { LogoWordmark } from './Logo'
import { RevealText } from './RevealText'
import { SiteFooter } from './SiteFooter'
import { ThemeToggle } from './ThemeToggle'
import { cx, display, eyebrowOnDark, focusRingOnDark } from './ui'

const LEDGER_FACTS = [
  'Deposits, withdrawals and transfers in one ledger',
  'A reference number on every movement',
  'Balances kept to the centavo',
]

function HomeLink() {
  return (
    <Link to="/" className={cx('inline-flex rounded-md', focusRingOnDark)}>
      <LogoWordmark size={34} variant="dark" />
    </Link>
  )
}

/**
 * The frame for the login and register pages, the only screens reachable
 * without a token. The whole page is the hero gradient and the form sits
 * directly on it, which is why its main action is the white pill.
 *
 * From `lg` up the page splits: the brand panel on the bright side of the
 * gradient, and the form on a darker plate where the white controls read best.
 * Below `lg` the brand panel is dropped and only the form remains, so a phone
 * loads straight into the fields.
 *
 * The brand panel has no heading on purpose: the page's one heading is the
 * tagline above the form, which is what tests and screen readers look for.
 */
export function AuthLayout({
  eyebrow,
  headline,
  subtitle,
  children,
  footer,
}: {
  eyebrow: string
  headline: string
  subtitle: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <div className="hero-gradient min-h-dvh lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(28rem,1fr)]">
      <div className="hidden flex-col p-14 lg:flex">
        <HomeLink />
        {/* Optically centred in the space under the mark. Pinned to the bottom
            edge, the copy left a void in the middle of the panel that the eye
            reads as an unfinished page rather than as breathing room. */}
        <div className="flex flex-1 flex-col justify-center pb-8">
          <p className={cx('max-w-[11ch] text-display-xl text-on-dark', display)}>
            <RevealText text="Every peso, accounted for." delay={240} step={110} />
          </p>
          <ul className="mt-10 max-w-md divide-y divide-on-dark/15 border-y border-on-dark/15">
            {LEDGER_FACTS.map((fact) => (
              <li key={fact} className="py-3 text-sm text-on-dark-muted">
                {fact}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <main className="flex min-h-dvh flex-col px-5 py-8 sm:px-10 lg:border-l lg:border-on-dark/10 lg:px-14 lg:glass-veil">
        <div className="flex items-start justify-between gap-3">
          <div className="lg:hidden">
            <HomeLink />
          </div>
          {/* On the hero the plate material is frost; a light glass pill here
              would be the one bright rectangle on the page. */}
          <ThemeToggle variant="onDark" />
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <p className={cx(eyebrowOnDark, 'reveal-eyebrow')}>{eyebrow}</p>
          <h1 className={cx('mt-3 text-display-lg text-on-dark', display)}>
            <RevealText text={headline} delay={120} step={75} />
          </h1>
          <p className="mt-3 text-base text-pretty text-on-dark-muted">{subtitle}</p>

          <div className="mt-8">{children}</div>

          <p className="mt-8 text-sm text-on-dark-muted">{footer}</p>
        </div>

        <SiteFooter variant="dark" className="pt-6" />
      </main>
    </div>
  )
}
