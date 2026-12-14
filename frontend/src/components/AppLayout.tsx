import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Button } from './Button'
import { LogoWordmark } from './Logo'
import { SiteFooter } from './SiteFooter'
import { ThemeToggle } from './ThemeToggle'
import { cx, focusRing, focusRingOnDark } from './ui'

/**
 * The signed-in shell: a header with who you are, and an <Outlet/> where the
 * protected pages render. Reached only through <RequireAuth>.
 */
export function AppLayout() {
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
