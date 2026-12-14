import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initTheme, setTheme } from '../lib/theme'
import { ThemeToggle } from './ThemeToggle'

const root = document.documentElement

/** jsdom has no matchMedia, and the theme store asks it for the system default. */
function stubSystemPreference(prefersDark: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: prefersDark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia
}

beforeEach(() => {
  window.localStorage.clear()
  root.classList.remove('dark', 'theme-transition')
  setTheme('light')
  root.classList.remove('theme-transition')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ThemeToggle', () => {
  it('names the theme it switches to, not the one it is in', () => {
    render(<ThemeToggle />)

    expect(screen.getByRole('button')).toHaveAccessibleName('Switch to dark theme')
  })

  it('puts the theme on <html>, which is the only switch the tokens read', async () => {
    const user = userEvent.setup()
    render(<ThemeToggle />)

    await user.click(screen.getByRole('button'))

    expect(root.classList.contains('dark')).toBe(true)
    expect(screen.getByRole('button')).toHaveAccessibleName('Switch to light theme')
  })

  it('remembers the choice across a reload', async () => {
    const user = userEvent.setup()
    render(<ThemeToggle />)

    await user.click(screen.getByRole('button'))

    expect(window.localStorage.getItem('sinag-theme')).toBe('dark')
  })

  it('starts from the stored choice rather than the system one', () => {
    stubSystemPreference(false)
    window.localStorage.setItem('sinag-theme', 'dark')

    initTheme()

    expect(root.classList.contains('dark')).toBe(true)
  })

  it('follows the system preference when nothing has been chosen yet', () => {
    stubSystemPreference(true)
    window.localStorage.clear()

    initTheme()

    expect(root.classList.contains('dark')).toBe(true)
    render(<ThemeToggle />)
    expect(screen.getByRole('button')).toHaveAccessibleName('Switch to light theme')
  })

  it('uses an outlined control on the photograph, where a light plate would glare', () => {
    render(<ThemeToggle variant="onDark" />)

    expect(screen.getByRole('button')).toHaveClass('bg-transparent', 'text-on-dark')
  })
})
