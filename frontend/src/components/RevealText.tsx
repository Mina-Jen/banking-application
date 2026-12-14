import { Fragment, type CSSProperties } from 'react'

/**
 * A phrase that rises into place one word at a time. The words stay real text
 * separated by real spaces, so the heading reads normally for search engines,
 * screen readers and tests; only the visual treatment is staggered.
 *
 * The animation itself lives in `.reveal-word` (index.css); the delays ride on
 * custom properties so a caller can tune the entrance without new classes.
 */
export function RevealText({
  text,
  delay = 0,
  step = 80,
  className,
}: {
  text: string
  /** Milliseconds before the first word moves. */
  delay?: number
  /** Milliseconds between one word and the next. */
  step?: number
  className?: string
}) {
  const words = text.split(' ')

  return (
    <span className={className}>
      {words.map((word, index) => (
        <Fragment key={`${index}-${word}`}>
          <span
            className="reveal-word"
            style={
              {
                '--reveal-index': index,
                '--reveal-delay': `${delay}ms`,
                '--reveal-step': `${step}ms`,
              } as CSSProperties
            }
          >
            {word}
          </span>
          {index < words.length - 1 ? ' ' : null}
        </Fragment>
      ))}
    </span>
  )
}
