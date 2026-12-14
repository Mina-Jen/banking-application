import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { LogoWordmark } from './Logo'
import { SiteFooter } from './SiteFooter'
import { ThemeToggle } from './ThemeToggle'
import { cx, focusRingOnDark } from './ui'

/** What the app really does, set small along the foot of the photograph. */
const FACTS = [
  'Every movement gets a reference',
  'Balances to the centavo',
  'A code to your email on every sign-in',
]

/** The same Manila Bay morning the dashboard opens on. */
const PHOTO = 'url(/images/unang-sinag.jpg)'

function HomeLink() {
  return (
    <Link to="/" className={cx('inline-flex rounded-md', focusRingOnDark)}>
      <LogoWordmark size={30} variant="dark" />
    </Link>
  )
}

/**
 * The frame for the screens reachable without a token: sign in, the emailed
 * code, register, forgot and reset password.
 *
 * Bukang-liwayway, daybreak: from `lg` up, the Manila Bay morning fills the
 * left with the tagline in its sky, and the form waits on plain paper on the
 * right, so signing in reads as stepping into the light the dashboard opens on.
 * Below `lg` the photograph becomes a short band above the form, so a phone
 * still loads straight into the fields.
 *
 * The page's one heading is `title` ("Sign in", "Create your account"…); the
 * tagline on the photograph is not a heading.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string
  subtitle: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(28rem,35rem)]">
      <section
        aria-label="Sinag"
        className="relative isolate flex min-h-52 flex-col bg-depth-4 bg-cover p-5 text-on-dark sm:p-8 lg:min-h-dvh lg:p-12"
        style={{ backgroundImage: PHOTO, backgroundPosition: '30% 60%' }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,var(--color-photo-scrim)_0%,transparent_38%,transparent_55%,var(--color-photo-scrim)_100%)]"
        />
        <HomeLink />
        <p className="mt-auto hidden max-w-[14ch] text-[clamp(2.5rem,1rem+3vw,3.5rem)] leading-[1.05] font-medium tracking-[-0.02em] lg:block">
          Bukas na <span className="whitespace-nowrap">abot-kamay.</span>
        </p>
        <ul className="mt-6 hidden flex-wrap gap-x-8 gap-y-2 text-[0.9375rem] text-on-dark-muted lg:flex">
          {FACTS.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
        <p className="mt-auto text-lg font-medium tracking-[-0.01em] lg:hidden">Bukas na abot-kamay.</p>
      </section>

      <main className="flex flex-col px-5 py-6 sm:px-10 lg:min-h-dvh lg:px-16 lg:py-12">
        <div className="flex justify-end">
          <ThemeToggle />
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8 lg:mx-0 lg:max-w-md">
          <h1 className="m-0 text-[2rem] leading-tight font-medium tracking-[-0.02em] text-text">{title}</h1>
          <p className="mt-2 text-base text-pretty text-text-muted">{subtitle}</p>

          <div className="mt-8">{children}</div>

          <p className="mt-8 text-sm text-text-muted">{footer}</p>
        </div>

        <SiteFooter className="pt-6" />
      </main>
    </div>
  )
}
