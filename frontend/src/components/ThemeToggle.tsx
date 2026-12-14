import { useTheme } from '../lib/theme'
import { IconMoon, IconSun } from './Icon'
import { iconButton, iconButtonOnDark } from './ui'

/**
 * The light/dark switch.
 *
 * The glyph shows the theme the button takes you to, not the one you are in —
 * a moon on the light app, a sun on the dark one — and the accessible name says
 * the same thing in words, so the icon is never the only cue.
 *
 * `variant="onDark"` is the frost pill for the hero surfaces, where the plate
 * material would be a light rectangle in a dark room.
 */
export function ThemeToggle({ variant = 'plate' }: { variant?: 'plate' | 'onDark' }) {
  const { theme, toggleTheme } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const label = `Switch to ${next} theme`

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      data-qa-id="theme-toggle"
      className={variant === 'onDark' ? iconButtonOnDark : iconButton}
    >
      {/* Keyed on the theme so the glyph plays its swap rather than mutating in
          place: the moon rotates out and the sun rotates in. */}
      <span key={theme} className="theme-swap block h-5 w-5">
        {theme === 'dark' ? (
          <IconSun className="h-5 w-5" />
        ) : (
          <IconMoon className="h-5 w-5" />
        )}
      </span>
    </button>
  )
}
