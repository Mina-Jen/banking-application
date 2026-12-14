import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { bankingApi } from '../api/banking'
import { FLAGS_CHANGED } from '../lib/flags'
import { useAuth } from '../auth/AuthContext'
import { Button } from './Button'
import { LogoWordmark } from './Logo'
import { SiteFooter } from './SiteFooter'
import { ThemeToggle } from './ThemeToggle'
import { cx, focusRing, focusRingOnDark } from './ui'

/** The number of OPEN flags, refreshed on every admin page change and decision. */
function useOpenFlagCount(enabled: boolean, pathname: string): number | null {
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    if (!enabled) {
      return
    }
    let active = true
    const load = () =>
      bankingApi
        .anomalyFlags('OPEN', 0, 1)
        .then((page) => active && setCount(page.totalElements))
        .catch(() => active && setCount(null))
    void load()
    window.addEventListener(FLAGS_CHANGED, load)
    return () => {
      active = false
      window.removeEventListener(FLAGS_CHANGED, load)
    }
  }, [enabled, pathname])
  return count
}

/**
 * The admin shell (Bantay): from `lg` up a side rail with the two admin pages,
 * the open-flag count and who is signed in; below `lg` the same nav lies flat
 * as a top bar. One nav either way, so there is never a hidden duplicate.
 * The overview owns the full width of the column for its photo strip.
 */
function AdminShell() {
  const { username, signOut } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const reviewsActive = pathname.startsWith('/review')
  const overviewActive = !reviewsActive
  const openFlags = useOpenFlagCount(true, pathname)
  const fullBleed = pathname === '/'

  const railLink = (to: string, label: string, active: boolean, count?: number | null) => (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex min-h-10 items-center gap-3 rounded-md px-3 text-sm font-medium',
        focusRing,
        active ? 'bg-action-soft text-text' : 'text-text-muted hover:bg-surface-muted hover:text-text',
      )}
    >
      {label}
      {count ? (
        <span className="ml-auto rounded-sm bg-surface-muted px-1.5 text-xs font-semibold tabular-nums text-text ring-1 ring-line">
          <span className="sr-only">(</span>
          {count}
          <span className="sr-only"> open)</span>
        </span>
      ) : null}
    </Link>
  )

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] [--header-h:4.25rem]">
      <header className="glass sticky top-0 z-30 border-b border-line lg:h-dvh lg:border-r lg:border-b-0">
        <div className="flex min-h-[var(--header-h)] flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 sm:flex-nowrap sm:px-6 lg:h-full lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-1 lg:px-4 lg:py-6">
          <Link to="/" className={cx('rounded-md lg:mb-8 lg:px-2', focusRing)}>
            <LogoWordmark size={28} />
          </Link>
          <nav
            aria-label="Main"
            className="order-last flex w-full items-center gap-1 sm:order-none sm:ml-auto sm:w-auto lg:ml-0 lg:flex-col lg:items-stretch"
          >
            {railLink('/', 'Overview', overviewActive)}
            {railLink('/review', 'Review queue', reviewsActive, openFlags)}
          </nav>
          <div className="ml-auto flex items-center gap-2 sm:ml-0 lg:mt-auto lg:flex-col lg:items-stretch lg:gap-3 lg:px-2">
            <div className="hidden lg:block">
              <p className="text-sm font-semibold text-text">{username}</p>
              <p className="text-xs text-text-subtle">Administrator</p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="lg:flex-1"
                onClick={() => {
                  signOut()
                  navigate('/login', { replace: true })
                }}
              >
                Sign out
              </Button>
              <ThemeToggle variant="plate" />
            </div>
          </div>
        </div>
      </header>

      <div className="flex min-w-0 flex-col">
        <main className={cx('flex-1', fullBleed ? undefined : 'mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-10')}>
          <Outlet />
        </main>
        <SiteFooter className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6 lg:px-10" />
      </div>
    </div>
  )
}

/**
 * The signed-in shell: a header with who you are, and an <Outlet/> where the
 * protected pages render. Reached only through <RequireAuth>. Admins get the
 * side-rail shell instead.
 */
export function AppLayout() {
  const { isAdmin } = useAuth()
  return isAdmin ? <AdminShell /> : <CustomerShell />
}

function CustomerShell() {
  const { username, role, isAdmin, signOut } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const reviewsActive = pathname.startsWith('/review')
  const accountsActive = !reviewsActive
  // The customer's home lays its photograph under the header, so the header
  // turns transparent there and the page owns its full width.
  const onPhoto = pathname === '/' && !isAdmin

  const navLink = (to: string, label: string, active: boolean) => (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'rounded-md px-3 py-2 text-sm font-semibold',
        onPhoto ? focusRingOnDark : focusRing,
        onPhoto
          ? active
            ? 'text-on-dark underline decoration-sun decoration-2 underline-offset-8'
            : 'text-on-dark-muted hover:text-on-dark'
          : active
            ? 'bg-action-soft text-action-strong'
            : 'text-text-muted hover:bg-surface-muted hover:text-text',
      )}
    >
      {label}
    </Link>
  )

  return (
    <div className="min-h-screen [--header-h:4.25rem]">
      <header
        className={cx(
          'z-30 h-[var(--header-h)]',
          onPhoto ? 'relative text-on-dark' : 'glass sticky top-0 border-b border-line',
        )}
      >
        <div className="mx-auto flex h-full max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link
            to="/"
            className={cx(
              'rounded-md',
              onPhoto ? focusRingOnDark : focusRing,
            )}
          >
            <LogoWordmark size={28} variant={onPhoto ? 'dark' : 'light'} />
          </Link>

          <nav aria-label="Main" className="ml-auto flex items-center gap-1 sm:gap-4">
            {isAdmin ? (
              <>
                {navLink('/', 'Overview', accountsActive)}
                {navLink('/review', 'Review queue', reviewsActive)}
              </>
            ) : (
              navLink('/', 'Accounts', accountsActive)
            )}

            <div className="hidden text-right sm:block">
              <p className={cx('text-sm font-semibold', onPhoto ? 'text-on-dark' : 'text-text')}>{username}</p>
              <p className={cx('text-xs', onPhoto ? 'text-on-dark-muted' : 'text-text-subtle')}>
                {role === 'ADMIN' ? 'Administrator' : 'Customer'}
              </p>
            </div>

            <Button
              variant={onPhoto ? 'onDarkOutline' : 'secondary'}
              size="sm"
              onClick={() => {
                signOut()
                navigate('/login', { replace: true })
              }}
            >
              Sign out
            </Button>

            <ThemeToggle variant={onPhoto ? 'onDark' : 'plate'} />
          </nav>
        </div>
      </header>

      <main className={onPhoto ? undefined : 'mx-auto max-w-6xl px-4 py-8 sm:px-6'}>
        <Outlet />
      </main>

      {onPhoto ? null : <SiteFooter className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6" />}
    </div>
  )
}
