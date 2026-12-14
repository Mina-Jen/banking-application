import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react'
import { cx, focusRingOnDark, input, inputErrorOnDark, inputIdleOnDark, inputSurfaceOnDark } from './ui'

/** Six digits, as the backend issues them (app.auth.otp.length). */
export const OTP_LENGTH = 6

interface OtpInputProps {
  /** The digits entered so far, left to right, without separators. */
  value: string
  onChange(next: string): void
  disabled?: boolean
  invalid?: boolean
  autoFocus?: boolean
  /** Accessible name for the whole group. */
  label?: string
}

/**
 * A six-box one-time-code field.
 *
 * One `<input>` per digit keeps every box a real, individually focusable field,
 * so the browser's own one-time-code autofill, a screen reader and a numeric
 * phone keyboard all work. The group behaves like one control: typing advances,
 * Backspace retreats, and pasting the whole code fills every box at once.
 */
export function OtpInput({
  value,
  onChange,
  disabled = false,
  invalid = false,
  autoFocus = false,
  label = 'Six-digit code',
}: OtpInputProps) {
  const boxes = useRef<Array<HTMLInputElement | null>>([])
  const digits = value.replace(/\D/g, '').slice(0, OTP_LENGTH)

  function focusBox(index: number) {
    const target = boxes.current[Math.max(0, Math.min(OTP_LENGTH - 1, index))]
    target?.focus()
    target?.select()
  }

  /** Replaces the digits from `start` onward with `inserted`. */
  function write(start: number, inserted: string) {
    const next = digits.split('')
    for (let offset = 0; offset < inserted.length && start + offset < OTP_LENGTH; offset++) {
      next[start + offset] = inserted[offset]
    }
    onChange(next.join('').slice(0, OTP_LENGTH))
  }

  function onBoxChange(index: number, raw: string) {
    const typed = raw.replace(/\D/g, '')

    if (typed === '') {
      // Deletion inside a filled box: drop that digit, keep focus here.
      onChange(digits.slice(0, index) + digits.slice(index + 1))
      return
    }

    if (typed.length > 1) {
      // Autofill or a fast keypad can deliver several digits at once.
      const start = typed.length >= OTP_LENGTH ? 0 : index
      write(start, typed)
      focusBox(start + typed.length)
      return
    }

    write(index, typed)
    focusBox(index + 1)
  }

  function onKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace') {
      if (digits[index]) {
        // The change event clears this box; keep the caret here.
        return
      }
      event.preventDefault()
      const previous = digits.slice(0, index - 1) + digits.slice(index)
      onChange(previous)
      focusBox(index - 1)
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusBox(index - 1)
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusBox(index + 1)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      focusBox(0)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      focusBox(OTP_LENGTH - 1)
    }
  }

  function onPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '')
    if (pasted === '') {
      return
    }
    event.preventDefault()
    const start = pasted.length >= OTP_LENGTH ? 0 : index
    write(start, pasted)
    focusBox(start + pasted.length)
  }

  return (
    <div role="group" aria-label={label} className="flex gap-2">
      {Array.from({ length: OTP_LENGTH }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            boxes.current[index] = element
          }}
          value={digits[index] ?? ''}
          onChange={(event) => onBoxChange(index, event.target.value)}
          onKeyDown={(event) => onKeyDown(index, event)}
          onPaste={(event) => onPaste(index, event)}
          onFocus={(event) => event.target.select()}
          // A click also selects the digit, so typing over a box replaces it
          // instead of being swallowed by maxLength.
          onClick={(event) => event.currentTarget.select()}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          autoFocus={autoFocus && index === 0}
          disabled={disabled}
          aria-label={`Digit ${index + 1}`}
          aria-invalid={invalid || undefined}
          className={cx(
            input,
            inputSurfaceOnDark,
            invalid ? inputErrorOnDark : inputIdleOnDark,
            focusRingOnDark,
            'w-11 px-0 text-center text-lg font-semibold tabular-nums',
          )}
        />
      ))}
    </div>
  )
}
