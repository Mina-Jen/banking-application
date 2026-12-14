import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RevealText } from './RevealText'

describe('RevealText', () => {
  it('splits a phrase into staggered words without changing its accessible name', () => {
    render(
      <h1>
        <RevealText text="BUKAS NA ABOT-KAMAY." delay={120} step={75} />
      </h1>,
    )

    expect(screen.getByRole('heading', { name: 'BUKAS NA ABOT-KAMAY.' })).toBeInTheDocument()

    const words = screen.getByRole('heading').querySelectorAll('.reveal-word')
    expect(words).toHaveLength(3)
    expect(words[1].getAttribute('style')).toContain('--reveal-index: 1')
    expect(words[1].getAttribute('style')).toContain('--reveal-delay: 120ms')
    expect(words[1].getAttribute('style')).toContain('--reveal-step: 75ms')
  })

  it('does not leave a trailing space in a one-word phrase', () => {
    render(<RevealText text="Sinag" />)

    expect(screen.getByText('Sinag')).toHaveTextContent(/^Sinag$/)
  })
})
