import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { OtpInput } from './OtpInput'

function Controlled({ onChange }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <OtpInput
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange?.(next)
      }}
    />
  )
}

function box(position: number): HTMLInputElement {
  return screen.getByLabelText(`Digit ${position}`) as HTMLInputElement
}

function code(): string {
  return Array.from({ length: 6 }, (_, index) => box(index + 1).value).join('')
}

describe('OtpInput', () => {
  it('renders one numeric box per digit in a labelled group', () => {
    render(<Controlled />)

    expect(screen.getByRole('group', { name: 'Six-digit code' })).toBeInTheDocument()
    for (let position = 1; position <= 6; position++) {
      expect(box(position)).toHaveAttribute('inputmode', 'numeric')
    }
    // The first box opts into the browser's one-time-code autofill.
    expect(box(1)).toHaveAttribute('autocomplete', 'one-time-code')
  })

  it('advances after every digit and collects the whole code', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Controlled onChange={onChange} />)

    await user.type(box(1), '123456')

    expect(code()).toBe('123456')
    expect(onChange).toHaveBeenLastCalledWith('123456')
  })

  it('ignores letters and punctuation', async () => {
    const user = userEvent.setup()
    render(<Controlled />)

    await user.type(box(1), 'a1-b')

    expect(code()).toBe('1')
  })

  it('backspace on an empty box steps back and clears the previous digit', async () => {
    const user = userEvent.setup()
    render(<Controlled />)

    await user.type(box(1), '12')
    // Focus sits on the third box, which is still empty.
    expect(box(3)).toHaveFocus()

    await user.keyboard('{Backspace}')

    expect(code()).toBe('1')
    expect(box(2)).toHaveFocus()
  })

  it('pastes a whole code into every box at once', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Controlled onChange={onChange} />)

    box(1).focus()
    await user.paste('123456')

    expect(code()).toBe('123456')
    expect(onChange).toHaveBeenLastCalledWith('123456')
  })

  it('pastes a partial code from the focused box onward', async () => {
    const user = userEvent.setup()
    render(<Controlled />)

    await user.type(box(1), '12')
    box(3).focus()
    await user.paste('34')

    expect(code()).toBe('1234')
  })

  it('replaces a digit when the user types over it', async () => {
    const user = userEvent.setup()
    render(<Controlled />)

    await user.type(box(1), '12')
    box(1).focus()
    await user.type(box(1), '9')

    expect(code()).toBe('92')
  })

  it('walks the boxes with the arrow keys', async () => {
    const user = userEvent.setup()
    render(<Controlled />)

    box(1).focus()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(box(3)).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(box(2)).toHaveFocus()
  })
})
