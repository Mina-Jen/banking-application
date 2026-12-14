import { useSyncExternalStore } from 'react'

/**
 * The light/dark theme, kept as a class on <html> rather than as React state.
 *
 * Every colour in the app resolves through a token that `html.dark` re-cuts (see
 * index.css), so switching a theme is one class change and no component has to
 * know about it. The store is module-level, not component state, because the
 * toggle is mounted in two different layouts and the two must never disagree.
 */
export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'sinag-theme'

/** Length of the cross-fade in index.css, plus a frame of slack. */
const TRANSITION_MS = 240

let current: Theme = 'light'
const listeners = new Set<() => void>()

function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function storedTheme(): Theme | null {
  const stored = window.localStorage.getItem(STORAGE_KEY)
  return stored === 'light' || stored === 'dark' ? stored : null
}

function paint(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

/**
 * Sets the class before the first render, so the app never paints one palette
 * and then corrects itself. Called from main.tsx.
 */
export function initTheme(): void {
  current = storedTheme() ?? systemTheme()
  paint(current)
}

export function setTheme(theme: Theme): void {
  current = theme
  window.localStorage.setItem(STORAGE_KEY, theme)

  // The cross-fade class exists only for the moment of the change: leave it on
  // and every hover and focus transition in the app inherits its timing.
  const root = document.documentElement
  root.classList.add('theme-transition')
  paint(theme)
  window.setTimeout(() => root.classList.remove('theme-transition'), TRANSITION_MS)

  listeners.forEach((listener) => listener())
}

export function toggleTheme(): void {
  setTheme(current === 'dark' ? 'light' : 'dark')
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The active theme and the function that flips it. */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const theme = useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  )
  return { theme, toggleTheme }
}
